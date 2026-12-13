// A password-reset token is a bearer credential: whoever holds it sets a new password. The request for one is
// unauthenticated, so anyone who can read the Verification table (a backup, a read replica, an injection, an
// operator) could mint a token for any account and take it from the table. The table must therefore hold only a
// hash of it. Runs the product's own better-auth options against better-auth's in-memory adapter.
import { createHash } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { describe, expect, it } from 'vitest'
import { buildOptions } from '../src/auth/better-auth.js'
import type { EmailSender, VerificationEmail } from '../src/auth/email-sender.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { OAUTH_GRANT_MODELS, stepUpIdentifier } from '../src/auth/step-up.js'

const API = 'http://localhost:3000'
const WEB = 'http://localhost:8081'
const EMAIL = 'reset-at-rest@example.com'
const NEW_PASSWORD = 'Ganz-Neues-Passwort-2!'

interface VerificationRow {
  readonly identifier: string
  readonly value: string
}

function setUp() {
  const now = new Date()
  const db: Record<string, Array<Record<string, unknown>>> = {
    user: [{ id: 'user-1', email: EMAIL, emailVerified: true, name: 'Reset', createdAt: now, updatedAt: now }],
    account: [{ id: 'account-1', userId: 'user-1', providerId: 'credential', accountId: 'user-1', password: 'not-a-usable-hash', createdAt: now, updatedAt: now }],
    session: [],
    verification: [],
  }
  const mails: VerificationEmail[] = []
  const emailSender: EmailSender = {
    sendVerificationEmail: async () => undefined,
    sendPasswordResetEmail: async (mail) => {
      mails.push(mail)
    },
    sendExistingAccountNotice: async () => undefined,
    sendUnverifiedAccountWarning: async () => undefined,
    sendReminder: async () => undefined,
  }
  // The reset ends the account's assistant grants through Prisma directly; there are none here.
  const prisma = Object.fromEntries(OAUTH_GRANT_MODELS.map((model) => [model, { deleteMany: async () => ({ count: 0 }) }])) as unknown as PrismaClient
  const options = buildOptions({
    prisma,
    secret: 'reset-at-rest-secret-at-least-32-characters',
    baseUrl: API,
    webAppUrl: WEB,
    trustedOrigins: [],
    emailSender,
    rateLimitStorage: createResettableRateLimitStorage({ redisUrl: '' }),
  })
  // The product's options with one difference: the rows live in memory instead of Postgres. The breach check
  // would call a third party for the new password; it is not what this test is about.
  const auth = betterAuth({ ...options, database: memoryAdapter(db), plugins: (options.plugins ?? []).filter((plugin) => plugin.id !== 'have-i-been-pwned') })
  const post = (path: string, body: unknown): Promise<Response> =>
    auth.handler(new Request(`${API}/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: WEB }, body: JSON.stringify(body) }))
  const rows = (): VerificationRow[] => db.verification as unknown as VerificationRow[]
  return { auth, db, mails, post, rows }
}

async function requestReset(kit: ReturnType<typeof setUp>): Promise<string> {
  const response = await kit.post('/request-password-reset', { email: EMAIL, redirectTo: `${WEB}/passwort-zuruecksetzen` })
  expect(response.status).toBe(200)
  expect(kit.mails).toHaveLength(1)
  const token = kit.mails[0]!.token
  expect(token.length).toBeGreaterThanOrEqual(24)
  return token
}

describe('password-reset token at rest', () => {
  it('keeps the normal response but sends no password link to a passwordless user', async () => {
    const kit = setUp()
    kit.db.account = []
    const response = await kit.post('/request-password-reset', { email: EMAIL, redirectTo: WEB + '/passwort-zuruecksetzen' })
    expect(response.status).toBe(200)
    expect(kit.mails).toHaveLength(0)
    expect(kit.db.account).toHaveLength(0)
    expect(kit.db.session).toHaveLength(0)
  })

  it('stores no row from which the mailed token can be read', async () => {
    const kit = setUp()
    const token = await requestReset(kit)

    const ofUser = kit.rows().filter((row) => row.value === 'user-1')
    expect(ofUser).toHaveLength(1)
    for (const row of kit.rows()) {
      expect(row.identifier).not.toContain(token)
      expect(row.value).not.toContain(token)
    }
    // What is stored is the SHA-256 of the identifier, so the row cannot be turned back into the link.
    expect(ofUser[0]!.identifier).toBe(createHash('sha256').update(`reset-password:${token}`).digest('base64url'))
  })

  it('still redeems the mailed token once, and only once', async () => {
    const kit = setUp()
    const token = await requestReset(kit)

    const reset = await kit.post('/reset-password', { newPassword: NEW_PASSWORD, token })
    expect(reset.status).toBe(200)
    expect(kit.rows().filter((row) => row.value === 'user-1')).toHaveLength(0)

    const again = await kit.post('/reset-password', { newPassword: NEW_PASSWORD, token })
    expect(again.status).toBe(400)
  })

  it('does not accept the stored hash in place of the token', async () => {
    const kit = setUp()
    await requestReset(kit)
    const stored = kit.rows().find((row) => row.value === 'user-1')!.identifier

    const reset = await kit.post('/reset-password', { newPassword: NEW_PASSWORD, token: stored })
    expect(reset.status).toBe(400)
  })

  it('keeps the step-up grant under its plain identifier, which the /v1 guard reads from the table', async () => {
    const kit = setUp()
    const context = await kit.auth.$context
    const identifier = stepUpIdentifier('session-1')
    await context.internalAdapter.createVerificationValue({ identifier, value: 'user-1', expiresAt: new Date(Date.now() + 60_000) })

    expect(kit.rows().some((row) => row.identifier === identifier)).toBe(true)
  })
})
