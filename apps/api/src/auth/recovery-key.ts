import { createHash, randomBytes, randomInt } from 'node:crypto'
import { Logger } from '@nestjs/common'
import { disconnectAssistants } from './oauth-grant-models.js'
import { getCurrentAdapter, runWithTransaction } from '@better-auth/core/context'
import type { AuthContext } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import * as z from 'zod'
import type { EmailSender } from './email-sender.js'
import { STEP_UP_WINDOW_MS } from './step-up-policy.js'

type Store = AuthContext['internalAdapter']
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
export const recoveryId = (userId: string, keyDigest: string) => 'enrol-backup:' + digest(userId + ':' + keyDigest)
export const indexId = (userId: string) => 'enrol-index:' + digest(userId)
const proofId = (session: string) => 'enrol-device:' + digest(session)
const pendingId = (session: string, key: string) => 'enrol-change:' + digest(session + ':' + key)
const active = (row: { expiresAt: Date } | null | undefined) => row && new Date(row.expiresAt).getTime() > Date.now()
const invalid = () => new APIError('BAD_REQUEST', { message: 'Bitte starte die Erneuerung erneut.' })
const keyInput = z.string().max(64).transform(value => value.replace(/[\s-]/g, '').toLowerCase()).pipe(z.string().regex(/^[a-f0-9]{32}$/))
const owner = z.object({ userId: z.string().min(1), migrate: z.boolean().optional() })

// The index holds only the account-bound identifier. Pre-index keys remain usable until first rotation.
export async function saveRecoveryKey(db: Store, userId: string, next: string) {
  const expiresAt = new Date()
  expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 10)
  const identifier = recoveryId(userId, next)
  await db.consumeVerificationValue(indexId(userId))
  await db.createVerificationValue({ identifier, value: 'saved', expiresAt })
  await db.createVerificationValue({ identifier: indexId(userId), value: identifier, expiresAt })
  const reminder = 'enrol-reminder:' + userId
  await db.consumeVerificationValue(reminder)
  await db.createVerificationValue({ identifier: reminder, value: 'pending', expiresAt })
  return expiresAt
}

export const recordPasskeyProof = {
  matcher: (ctx: { path?: string | undefined }) => ctx.path === '/passkey/verify-authentication',
  handler: createAuthMiddleware(async ctx => {
    const current = ctx.context.newSession
    if (!current) return
    await ctx.context.internalAdapter.createVerificationValue({
      identifier: proofId(current.session.id), value: current.user.id, expiresAt: new Date(Date.now() + STEP_UP_WINDOW_MS),
    })
  }),
}

async function account(ctx: Parameters<typeof getSessionFromCtx>[0], userId: string, requireProof: boolean) {
  ctx.setHeader('Cache-Control', 'no-store')
  const session = await getSessionFromCtx(ctx)
  if (!session || session.user.id !== userId) throw new APIError('UNAUTHORIZED')
  const db = ctx.context.internalAdapter
  if (requireProof) {
    const proof = await db.findVerificationValue(proofId(session.session.id))
    if (!proof || !active(proof) || proof.value !== userId) throw new APIError('FORBIDDEN', { code: 'PASSKEY_REQUIRED', message: 'Bitte erneut mit Passkey anmelden.' })
  }
  return { db, sessionId: session.session.id, email: session.user.email }
}

export async function providerRetired(db: Store, userId: string): Promise<boolean> {
  const user = await db.findUserById(userId)
  if (!user) throw new APIError('UNAUTHORIZED')
  return 'providerRetired' in user && user.providerRetired === true
}

async function requireProviderAccount(db: Store, userId: string) {
  const accounts = await db.findAccounts(userId)
  if (!accounts.length || !accounts.every(a => ['apple', 'google'].includes(a.providerId)) ||
      await providerRetired(db, userId) || await db.findVerificationValue(indexId(userId))) throw invalid()
}

export function recoveryEndpoints(sender: EmailSender, web: string, limit: (action: string, user: string, max: number) => Promise<void>) {
  return {
    keyStatus: createAuthEndpoint('/enrol/key/status', { method: 'POST', body: owner }, async ctx => {
      const { db } = await account(ctx, ctx.body.userId, false)
      const row = await db.findVerificationValue(indexId(ctx.body.userId))
      return ctx.json({ expiresAt: row?.expiresAt ?? null, providerRetired: await providerRetired(db, ctx.body.userId) })
    }),
    keyPrepare: createAuthEndpoint('/enrol/key/prepare', { method: 'POST', body: owner.extend({ previous: keyInput.optional() }) }, async ctx => {
      const { userId, previous } = ctx.body
      const { db, sessionId, email } = await account(ctx, userId, true)
      if (ctx.body.migrate) {
        await requireProviderAccount(db, userId)
        await limit('provider-send', userId, 4)
        const key = randomBytes(16).toString('hex')
        const code = randomInt(100_000_000).toString().padStart(8, '0')
        await db.createVerificationValue({
          identifier: pendingId(sessionId, key + ':' + code), value: 'provider:' + digest(email),
          expiresAt: new Date(Date.now() + STEP_UP_WINDOW_MS),
        })
        await sender.sendVerificationEmail({
          to: email, subject: 'SteuerEule – Wechsel zur Passkey-Anmeldung', url: web + '/login',
          token: code, enrolmentCode: code, migration: true,
        })
        return ctx.json({ key: key.match(/.{4}/g)!.join('-') })
      }
      const index = await db.findVerificationValue(indexId(userId))
      const old = index?.value ?? (previous && recoveryId(userId, digest(previous)))
      if (!old || !active(await db.findVerificationValue(old))) throw invalid()
      const key = randomBytes(16).toString('hex')
      await db.createVerificationValue({ identifier: pendingId(sessionId, key), value: old, expiresAt: new Date(Date.now() + STEP_UP_WINDOW_MS) })
      return ctx.json({ key: key.match(/.{4}/g)!.join('-') })
    }),
    keyReplace: createAuthEndpoint('/enrol/key/replace', { method: 'POST', body: owner.extend({ key: keyInput, code: z.string().regex(/^\d{8}$/).optional() }) }, async ctx => {
      const { userId, key } = ctx.body
      const { db, sessionId, email } = await account(ctx, userId, true)
      const { migrate, code } = ctx.body
      if (migrate) {
        if (!code) throw invalid()
        await limit('provider-confirm', userId, 10)
      }
      const expiresAt = await runWithTransaction(ctx.context.adapter, async () => {
        if (migrate) {
          await requireProviderAccount(db, userId)
          const proof = await db.consumeVerificationValue(pendingId(sessionId, key + ':' + code))
          if (!proof || !active(proof) || proof.value !== 'provider:' + digest(email)) throw invalid()
          const adapter = await getCurrentAdapter(ctx.context.adapter)
          const changed = await adapter.updateMany({
            model: 'user', where: [{ field: 'id', value: userId }, { field: 'providerRetired', value: false }],
            update: { providerRetired: true },
          })
          if (changed !== 1) throw invalid()
          await adapter.deleteMany({ model: 'session', where: [{ field: 'userId', value: userId }, { field: 'id', operator: 'ne', value: sessionId }] })
          await disconnectAssistants(adapter, userId)
          return saveRecoveryKey(db, userId, digest(key))
        }
        const pending = await db.consumeVerificationValue(pendingId(sessionId, key))
        if (!pending || !active(pending) || !active(await db.consumeVerificationValue(pending.value))) throw invalid()
        return saveRecoveryKey(db, userId, digest(key))
      })
      try {
        await sender.sendExistingAccountNotice({ to: email, url: web + '/login', subject: migrate ? 'SteuerEule – Passkey-Anmeldung aktiviert' : 'SteuerEule – Wiederherstellungsschlüssel erneuert', kind: migrate ? 'provider-retired' : 'key-renewed' })
      } catch {
        Logger.error('Recovery key notification could not be delivered', 'PasskeyRecovery')
      }
      return ctx.json({ expiresAt, providerRetired: await providerRetired(db, userId) })
    }),
  }
}
