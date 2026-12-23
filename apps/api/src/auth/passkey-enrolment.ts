import { recoveryId, saveRecoveryKey, recoveryEndpoints, recordPasskeyProof } from './recovery-key.js'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { Logger } from '@nestjs/common'
import { disconnectAssistants } from '../session/oauth-grant-models.js'
import { getCurrentAdapter, queueAfterTransactionHook } from '@better-auth/core/context'
import { passkey } from '@better-auth/passkey'
import type { BetterAuthPlugin } from 'better-auth'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { APIError, createAuthEndpoint, getSessionFromCtx } from 'better-auth/api'
import * as z from 'zod'
import type { EmailSender } from '../mail/email-sender.js'
import type { ResettableRateLimitStorage } from './rate-limit-storage.js'

const address = z.string().trim().email().max(254).toLowerCase()
const requestBody = z.object({ email: address, recovery: z.boolean() })
const confirmBody = requestBody.extend({
  requestId: z.string().regex(/^[a-f0-9]{32}$/),
  code: z.string().regex(/^\d{8}$/),
  recoveryKey: z.string().max(64).optional(),
})
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const proofId = (id: string, email: string, recovery: boolean, code: string) =>
  'enrol-mail:' + digest(JSON.stringify([id, email, recovery, code]))
const minutes = (n: number) => new Date(Date.now() + n * 60_000)
export const ENROL_COOKIE = 'steuereule.enrol'
const invalid = () =>
  new APIError('BAD_REQUEST', {
    code: 'ENROL_INVALID',
    message: 'Einrichtung nicht möglich. Prüfe deine Angaben oder fordere einen neuen Code an.',
  })
const ticketId = (token: string) => 'enrol-ticket:' + digest(token)
const valid = (row: { expiresAt: Date } | null | undefined) => row && new Date(row.expiresAt) > new Date()
const ticket = z.object({
  email: address,
  nonce: z.string(),
  owner: z.string().nullable(),
  previous: z.string().nullable(),
  next: z.string(),
})

// A mailbox proof is scoped to one new enrolment. It never authenticates an
// existing account. Recovery additionally requires the separately saved key.
export function enrolmentPlugin(sender: EmailSender, web: string, limits: ResettableRateLimitStorage, sameSite: 'lax' | 'none'): BetterAuthPlugin {
  async function limit(action: string, email: string, max: number) {
    const result = await limits.consume('enrol-' + action + ':' + digest(email), { window: 900, max })
    if (!result.allowed) throw new APIError('TOO_MANY_REQUESTS', { message: 'Bitte versuche es später erneut.' })
  }
  return {
    id: 'passkey-enrolment',
    schema: { user: { fields: {
      providerRetired: { type: 'boolean', defaultValue: false, input: false, required: false },
      recoveryRevision: { type: 'string', input: false, required: false, returned: false },
      recoveryExpiresAt: { type: 'date', input: false, required: false, returned: false },
    } } },
    hooks: { after: [recordPasskeyProof] },
    endpoints: {
      ...recoveryEndpoints(sender, web, limit),
      enrolRequest: createAuthEndpoint('/enrol/request', { method: 'POST', body: requestBody }, async (ctx) => {
        if (await getSessionFromCtx(ctx)) throw invalid()
        const { email, recovery } = ctx.body
        await limit('send', email, 4)
        const requestId = randomBytes(16).toString('hex')
        const code = randomInt(100_000_000).toString().padStart(8, '0')
        // Same response and mail delivery for all addresses. Account lookup
        // happens only after the recipient has supplied the one-use code.
        await ctx.context.internalAdapter.createVerificationValue({
          identifier: proofId(requestId, email, recovery, code),
          value: 'pending',
          expiresAt: minutes(10),
        })
        await sender.sendVerificationEmail({
          to: email,
          subject: recovery ? 'SteuerEule – Passkey wiederherstellen' : 'SteuerEule – E-Mail bestätigen',
          recovery,
          url: web + '/login',
          token: code,
          enrolmentCode: code,
        })
        return ctx.json({ requestId })
      }),
      enrolConfirm: createAuthEndpoint('/enrol/confirm', { method: 'POST', body: confirmBody }, async (ctx) => {
        if (await getSessionFromCtx(ctx)) throw invalid()
        const { email, recovery, requestId, code, recoveryKey } = ctx.body
        const db = ctx.context.internalAdapter
        await limit('confirm', email + ':' + requestId, 10)
        const proof = await db.consumeVerificationValue(proofId(requestId, email, recovery, code))
        if (!valid(proof)) throw invalid()
        const existing = await db.findUserByEmail(email)
        if (!recovery && existing) throw new APIError('CONFLICT', { code: 'ENROL_EXISTS', message: 'Bitte melde dich an.' })
        const owner = existing?.user.id ?? null
        const previous = owner && recoveryKey ? recoveryId(owner, digest(recoveryKey.replace(/[\s-]/g, '').toLowerCase())) : null
        if (recovery && (!owner || !previous || !valid(await db.findVerificationValue(previous)))) throw invalid()
        const token = randomBytes(32).toString('hex')
        const nonce = randomBytes(16).toString('hex')
        const key = randomBytes(16).toString('hex')
        await db.createVerificationValue({
          identifier: ticketId(token),
          expiresAt: minutes(10),
          value: await symmetricEncrypt({
            key: ctx.context.secret,
            data: JSON.stringify({ email, owner, previous, nonce, next: digest(key) }),
          }),
        })
        ctx.setCookie(ENROL_COOKIE, token, {
          httpOnly: true,
          secure: web.startsWith('https:'),
          sameSite: web.startsWith('https:') ? sameSite : 'lax',
          path: '/',
          maxAge: 600,
        })
        ctx.setHeader('Cache-Control', 'no-store')
        return ctx.json({ nonce, recoveryKey: key.match(/.{4}/g)!.join('-') })
      }),
    },
  }
}

export function passkeyPlugin(webAppUrl: string, sender: EmailSender): BetterAuthPlugin {
  return passkey({
    rpID: new URL(webAppUrl).hostname,
    rpName: 'SteuerEule',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    authentication: {
      afterVerification({ verification }) {
        if (!verification.authenticationInfo.userVerified) throw invalid()
      },
    },
    registration: {
      requireSession: false,
      async resolveUser({ ctx, context }) {
        const token = ctx.getCookie(ENROL_COOKIE)
        if (!token) throw invalid()
        const row = await ctx.context.internalAdapter.findVerificationValue(ticketId(token))
        if (!row || !valid(row)) throw invalid()
        const data = ticket.parse(JSON.parse(await symmetricDecrypt({ key: ctx.context.secret, data: row.value })))
        if (context !== data.nonce) throw invalid()
        // The WebAuthn handle predates the user row. The credential ID links to the final userId.
        return { id: data.nonce, name: data.email, displayName: data.email }
      },
      async afterVerification({ ctx, user, context, verification }) {
        if (!context) {
          if (!(await getSessionFromCtx(ctx))) throw invalid()
          return // existing, stepped-up account
        }
        const token = ctx.getCookie(ENROL_COOKIE)
        if (!token || !ctx.body.createSession || !verification.registrationInfo?.userVerified || (await getSessionFromCtx(ctx)))
          throw invalid()
        const db = ctx.context.internalAdapter
        const row = await db.consumeVerificationValue(ticketId(token))
        if (!row || !valid(row)) throw invalid()
        const data = ticket.parse(JSON.parse(await symmetricDecrypt({ key: ctx.context.secret, data: row.value })))
        if (context !== data.nonce || user.id !== data.nonce || user.name !== data.email) throw invalid()
        const existing = await db.findUserByEmail(data.email)
        let userId: string
        if (data.owner) {
          if (existing?.user.id !== data.owner || !data.previous || !valid(await db.consumeVerificationValue(data.previous)))
            throw invalid()
          userId = data.owner
          await db.deleteUserSessions(userId)
          const adapter = await getCurrentAdapter(ctx.context.adapter)
          await adapter.deleteMany({ model: 'passkey', where: [{ field: 'userId', value: userId }] })
          await disconnectAssistants(adapter, userId)
          await queueAfterTransactionHook(async () => {
            try {
              await sender.sendExistingAccountNotice({
                to: data.email,
                subject: 'SteuerEule – Deine Passkeys wurden ersetzt',
                url: webAppUrl + '/login',
                kind: 'passkeys-replaced',
              })
            } catch {
              Logger.error('Passkey replacement notification could not be delivered', 'PasskeyRecovery')
            }
          })
        } else {
          if (existing) throw invalid()
          userId = (await db.createUser({ email: data.email, emailVerified: true, name: '' }, { method: 'passkey' })).id
        }
        // Only a digest is persisted. A replacement rotates the offline key.
        await saveRecoveryKey(db, userId, data.next)
        ctx.setCookie(ENROL_COOKIE, '', { path: '/', maxAge: 0, httpOnly: true })
        return { userId }
      },
    },
  })
}
