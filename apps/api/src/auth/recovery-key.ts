import { RECOVERY_SUBJECT } from '../mail/email-content.js'
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { Logger } from '@nestjs/common'
import { disconnectAssistants } from '../session/oauth-grant-models.js'
import { getCurrentAdapter, runWithTransaction } from '@better-auth/core/context'
import type { AuthContext } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import * as z from 'zod'
import type { EmailSender } from '../mail/email-sender.js'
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
const owner = z.object({ userId: z.string().min(1), migrate: z.boolean().optional(), expired: z.boolean().optional() })
const proposal = z.object({ revision: z.string().uuid(), previous: z.string(), mode: z.enum(['provider', 'renew', 'expired']) })
const expired = () => new APIError('BAD_REQUEST', { code: 'KEY_PROPOSAL_EXPIRED', message: 'Die Bestätigung ist abgelaufen.' })
export const reminderPrefix = 'enrol-reminder:'
export const reminderId = (userId: string) => reminderPrefix + userId

async function keyState(db: Store, userId: string) {
  const user = await db.findUserById(userId) as { providerRetired?: boolean; recoveryRevision?: string; recoveryExpiresAt?: Date } | null
  if (!user) throw new APIError('UNAUTHORIZED')
  return { expiresAt: user.recoveryExpiresAt ?? null, revision: user.recoveryRevision ?? null, providerRetired: user.providerRetired === true }
}

// The index holds only the account-bound identifier. Pre-index keys remain usable until first rotation.
export async function saveRecoveryKey(db: Store, userId: string, next: string, revision: string = randomUUID()) {
  const expiresAt = new Date()
  expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 10)
  const identifier = recoveryId(userId, next)
  await db.consumeVerificationValue(indexId(userId))
  await db.createVerificationValue({ identifier, value: 'saved', expiresAt })
  await db.createVerificationValue({ identifier: indexId(userId), value: identifier, expiresAt })
  // A non-secret operation id survives expiry so a lost response and an expired key are distinguishable.
  await db.updateUser(userId, { recoveryRevision: revision, recoveryExpiresAt: expiresAt })
  // The sweep resolves the internal owner id to the current verified address. No address or key is copied.
  const reminder = reminderId(userId)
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
  // The step-up plugin runs first. Even a fresh provider login or password grant does not
  // replace device verification. Both checks must pass before changing a recovery method.
  let validUntil = new Date(Date.now() + STEP_UP_WINDOW_MS)
  if (requireProof) {
    const proof = await db.findVerificationValue(proofId(session.session.id))
    if (!proof || !active(proof) || proof.value !== userId) throw new APIError('FORBIDDEN', { code: 'PASSKEY_REQUIRED', message: 'Bitte erneut mit Passkey anmelden.' })
    validUntil = new Date(proof.expiresAt)
  }
  return { db, validUntil, sessionId: session.session.id, email: session.user.email }
}

export async function providerRetired(db: Store, userId: string): Promise<boolean> {
  return (await keyState(db, userId)).providerRetired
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
      return ctx.json(await keyState(db, ctx.body.userId))
    }),
    keyPrepare: createAuthEndpoint('/enrol/key/prepare', { method: 'POST', body: owner.extend({ previous: keyInput.optional() }) }, async ctx => {
      const { userId, previous, migrate, expired: reissue } = ctx.body
      const { db, sessionId, email, validUntil } = await account(ctx, userId, true)
      const key = randomBytes(16).toString('hex')
      const revision = randomUUID()
      if (migrate || reissue) {
        const mode = migrate ? 'provider' : 'expired'
        const state = await keyState(db, userId)
        if (migrate) await requireProviderAccount(db, userId)
        else if (!state.revision || !state.expiresAt || new Date(state.expiresAt).getTime() > Date.now()) throw invalid()
        await limit('provider-send', userId, 4)
        const code = randomInt(100_000_000).toString().padStart(8, '0')
        await db.createVerificationValue({
          identifier: pendingId(sessionId, key + ':' + code), expiresAt: validUntil,
          value: JSON.stringify({ mode, revision, previous: digest(email + ':' + state.revision) }),
        })
        await sender.sendVerificationEmail({
          to: email, subject: migrate ? RECOVERY_SUBJECT.migrate : RECOVERY_SUBJECT.reissue,
          url: web + '/login', token: code, enrolmentCode: code, migration: !!migrate, reissue: !migrate,
        })
      } else {
        const index = await db.findVerificationValue(indexId(userId))
        const old = index?.value ?? (previous && recoveryId(userId, digest(previous)))
        if (!old || !active(await db.findVerificationValue(old))) throw invalid()
        await db.createVerificationValue({
          identifier: pendingId(sessionId, key), expiresAt: validUntil, value: JSON.stringify({ mode: 'renew', revision, previous: old }),
        })
      }
      return ctx.json({ key: key.match(/.{4}/g)!.join('-'), revision, validUntil })
    }),
    keyReplace: createAuthEndpoint('/enrol/key/replace', { method: 'POST', body: owner.extend({ key: keyInput, code: z.string().regex(/^\d{8}$/).optional() }) }, async ctx => {
      const { userId, key, migrate, expired: reissue, code } = ctx.body
      const { db, sessionId, email } = await account(ctx, userId, true)
      if (migrate || reissue) {
        if (!code) throw invalid()
        await limit('provider-confirm', userId, 10)
      }
      await runWithTransaction(ctx.context.adapter, async () => {
        const row = await db.consumeVerificationValue(pendingId(sessionId, migrate || reissue ? key + ':' + code : key))
        if (!row) throw invalid()
        if (!active(row)) throw expired()
        const { mode, revision, previous } = proposal.parse(JSON.parse(row.value))
        if (migrate || reissue) {
          const state = await keyState(db, userId)
          if (mode !== (migrate ? 'provider' : 'expired') || previous !== digest(email + ':' + state.revision)) throw invalid()
          const adapter = await getCurrentAdapter(ctx.context.adapter)
          if (migrate) {
            await requireProviderAccount(db, userId)
            if (!await adapter.count({ model: 'passkey', where: [{ field: 'userId', value: userId }] })) throw invalid()
            const changed = await adapter.updateMany({
              model: 'user', where: [{ field: 'id', value: userId }, { field: 'providerRetired', value: false }],
              update: { providerRetired: true },
            })
            if (changed !== 1) throw invalid()
            await adapter.deleteMany({ model: 'session', where: [{ field: 'userId', value: userId }, { field: 'id', operator: 'ne', value: sessionId }] })
            await disconnectAssistants(adapter, userId)
          } else {
            if (!state.revision || !state.expiresAt || new Date(state.expiresAt).getTime() > Date.now()) throw invalid()
            const changed = await adapter.updateMany({
              model: 'user', where: [{ field: 'id', value: userId }, { field: 'recoveryRevision', value: state.revision }],
              update: { recoveryRevision: revision },
            })
            if (changed !== 1) throw invalid()
          }
        } else if (mode !== 'renew' || !active(await db.consumeVerificationValue(previous))) throw invalid()
        await saveRecoveryKey(db, userId, digest(key), revision)
      })
      try {
        await sender.sendExistingAccountNotice({ to: email, url: web + '/login', subject: migrate ? RECOVERY_SUBJECT.migrated : RECOVERY_SUBJECT.renewed, kind: migrate ? 'provider-retired' : 'key-renewed' })
      } catch {
        Logger.error('Recovery key notification could not be delivered', 'PasskeyRecovery')
      }
      return ctx.json(await keyState(db, userId))
    }),
  }
}
