// The guest takeover (REQ-006) moves a guest's data into the account on a confirmed sign-in. better-auth's two-factor
// plugin creates the session on a correct password, then deletes it and asks for the code. A takeover bound to the
// session creation would run for someone who knows the password but not the second factor, and move the data of a
// guest cookie they hold into the victim's account (audit 2026-12-02). The takeover must run when a session is
// established for good: after the whole request, with the two-factor challenge already applied.
import type { PrismaClient } from '@prisma/client'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildOptions } from '../src/auth/better-auth.js'
import type { EmailSender } from '../src/mail/email-sender.js'
import { runInSessionTokenScope } from '../src/session/hashed-session-token-adapter.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { signGuestSession } from '../src/session/guest-session.js'
import { generateTotp, secretFromTotpUri } from './support/totp.js'

const API = 'http://localhost:3000'
const WEB = 'http://localhost:8081'
const PASSWORD = 'a-fine-strong-password-1'
const GUEST_SECRET = 'guest-takeover-test-secret'
const GUEST_ID = '11111111-1111-4111-8111-111111111111'

function setUp() {
  const db: Record<string, Array<Record<string, unknown>>> = {
    user: [], account: [], session: [], verification: [], twoFactor: [], oauthAccessToken: [], oauthRefreshToken: [], oauthConsent: [], oauthClient: [],
  }
  // What the takeover would touch: the first thing it does is open the transaction that moves the guest's tables.
  const transaction = vi.fn(async () => undefined)
  const prisma = { $transaction: transaction, receipt: { findMany: async () => [] }, taxDataAccessLog: { create: async () => ({}) } } as unknown as PrismaClient
  const emailSender: EmailSender = {
    sendVerificationEmail: async () => undefined,
    sendPasswordResetEmail: async () => undefined,
    sendExistingAccountNotice: async () => undefined,
    sendUnverifiedAccountWarning: async () => undefined,
    sendReminder: async () => undefined,
  }
  const options = buildOptions({
    prisma,
    secret: 'guest-takeover-secret-at-least-32-characters',
    baseUrl: API,
    webAppUrl: WEB,
    trustedOrigins: [],
    emailSender,
    rateLimitStorage: createResettableRateLimitStorage({ redisUrl: '' }),
    databaseAdapter: memoryAdapter(db),
  })
  const auth = betterAuth({ ...options, rateLimit: { enabled: false }, plugins: (options.plugins ?? []).filter((plugin) => plugin.id !== 'have-i-been-pwned') })
  const request = (path: string, body: unknown, cookie = ''): Promise<Response> =>
    runInSessionTokenScope(() =>
      auth.handler(new Request(`${API}/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: WEB, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) })),
    )
  return { db, request, transaction }
}

type Kit = ReturnType<typeof setUp>
const guestCookie = `se_guest_session=${signGuestSession(GUEST_ID, GUEST_SECRET)}`
const cookieHeader = (response: Response): string => response.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')

async function registerAccount(kit: Kit, email: string): Promise<void> {
  expect((await kit.request('/sign-up/email', { email, password: PASSWORD, name: 'Takeover' })).status).toBe(200)
  for (const user of kit.db.user!) user.emailVerified = true
}

/** Turns the second factor on for the account and returns the secret the authenticator holds. */
async function enableTotp(kit: Kit, email: string): Promise<string> {
  const signedIn = await kit.request('/sign-in/email', { email, password: PASSWORD })
  const cookie = cookieHeader(signedIn)
  const enabled = (await (await kit.request('/two-factor/enable', { password: PASSWORD }, cookie)).json()) as { totpURI: string }
  const secret = secretFromTotpUri(enabled.totpURI)
  expect((await kit.request('/two-factor/verify-totp', { code: generateTotp(secret) }, cookie)).status).toBe(200)
  expect(kit.db.user![0]!.twoFactorEnabled).toBe(true)
  await kit.request('/sign-out', {}, cookie)
  kit.transaction.mockClear()
  return secret
}

describe('guest takeover and the second factor', () => {
  beforeEach(() => {
    vi.stubEnv('GUEST_SESSION_SECRET', GUEST_SECRET)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('an account without a second factor takes the guest over on sign-in and clears the guest cookie', async () => {
    const kit = setUp()
    await registerAccount(kit, 'plain@example.com')
    const response = await kit.request('/sign-in/email', { email: 'plain@example.com', password: PASSWORD }, guestCookie)
    expect(response.status).toBe(200)
    expect(kit.transaction).toHaveBeenCalledTimes(1)
    expect(response.headers.getSetCookie().join(';')).toMatch(/se_guest_session=;/)
  })

  it('a correct password without the second factor moves nothing', async () => {
    const kit = setUp()
    await registerAccount(kit, 'twofactor@example.com')
    await enableTotp(kit, 'twofactor@example.com')
    const sessionsBefore = kit.db.session!.length

    const response = await kit.request('/sign-in/email', { email: 'twofactor@example.com', password: PASSWORD }, guestCookie)
    expect(((await response.json()) as { twoFactorRedirect?: boolean }).twoFactorRedirect).toBe(true)
    expect(kit.db.session).toHaveLength(sessionsBefore)
    expect(kit.transaction).not.toHaveBeenCalled()
    // The guest keeps the cookie: nothing happened to it.
    expect(response.headers.getSetCookie().join(';')).not.toMatch(/se_guest_session=;/)
  })

  it('the guest is taken over once the second factor is given', async () => {
    const kit = setUp()
    await registerAccount(kit, 'verified@example.com')
    const secret = await enableTotp(kit, 'verified@example.com')

    const challenge = await kit.request('/sign-in/email', { email: 'verified@example.com', password: PASSWORD }, guestCookie)
    const pending = cookieHeader(challenge)
    expect(kit.transaction).not.toHaveBeenCalled()
    const verified = await kit.request('/two-factor/verify-totp', { code: generateTotp(secret) }, `${pending}; ${guestCookie}`)
    expect(verified.status).toBe(200)
    expect(kit.transaction).toHaveBeenCalledTimes(1)
    expect(verified.headers.getSetCookie().join(';')).toMatch(/se_guest_session=;/)
  })
})
