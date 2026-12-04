// ADR-0122 rule 4: the native app keeps the session token in SecureStore and sends it as `Authorization: Bearer`.
// This runs the product's own better-auth options (the bearer plugin included) through the real request handler and
// the product's session-token wrapper, rows in memory: the token a sign-in hands out opens the same session the
// cookie would, a revoke ends it on the next use, and a token that is not signed by the server opens nothing.
import type { PrismaClient } from '@prisma/client'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { describe, expect, it } from 'vitest'
import { buildOptions } from '../src/auth/better-auth.js'
import type { EmailSender } from '../src/auth/email-sender.js'
import { runInSessionTokenScope } from '../src/auth/hashed-session-token-adapter.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { bearerTokenOf, isSessionBearerToken } from '../src/auth/session-bearer.js'
import { mergeTrustedOrigins, NATIVE_APP_SCHEME_ORIGIN } from '../src/auth/trusted-origins.js'

const API = 'http://localhost:3000'
const WEB = 'http://localhost:8081'
const EMAIL = 'native-bearer@example.com'
const PASSWORD = 'a-fine-strong-password-1'

function setUp() {
  const db: Record<string, Array<Record<string, unknown>>> = { user: [], account: [], session: [], verification: [], oauthAccessToken: [], oauthRefreshToken: [], oauthConsent: [], oauthClient: [] }
  const emailSender: EmailSender = {
    sendVerificationEmail: async () => undefined,
    sendPasswordResetEmail: async () => undefined,
    sendExistingAccountNotice: async () => undefined,
    sendUnverifiedAccountWarning: async () => undefined,
    sendReminder: async () => undefined,
  }
  const options = buildOptions({
    prisma: {} as PrismaClient,
    secret: 'session-bearer-secret-at-least-32-characters',
    baseUrl: API,
    webAppUrl: WEB,
    trustedOrigins: [],
    emailSender,
    rateLimitStorage: createResettableRateLimitStorage({ redisUrl: '' }),
    databaseAdapter: memoryAdapter(db),
  })
  const auth = betterAuth({ ...options, rateLimit: { enabled: false }, plugins: (options.plugins ?? []).filter((plugin) => plugin.id !== 'have-i-been-pwned') })
  // A native client sends no Origin and no cookie: only the bearer.
  const call = (path: string, init: { body?: unknown; bearer?: string } = {}): Promise<Response> =>
    runInSessionTokenScope(() =>
      auth.handler(
        new Request(`${API}/api/auth${path}`, {
          method: init.body === undefined ? 'GET' : 'POST',
          headers: { 'content-type': 'application/json', ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}) },
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        }),
      ),
    )
  return { db, auth, call }
}

async function nativeSignIn(kit: ReturnType<typeof setUp>): Promise<string> {
  expect((await kit.call('/sign-up/email', { body: { email: EMAIL, password: PASSWORD, name: 'Native' } })).status).toBe(200)
  for (const user of kit.db.user!) user.emailVerified = true
  const response = await kit.call('/sign-in/email', { body: { email: EMAIL, password: PASSWORD } })
  expect(response.status).toBe(200)
  const token = response.headers.get('set-auth-token')
  expect(token, 'the sign-in hands the signed session token to a client that reads headers').toBeTruthy()
  return token!
}

describe('the session token as a bearer (ADR-0122 rule 4)', () => {
  it('a sign-in hands out a signed token that opens the same session the cookie would', async () => {
    const kit = setUp()
    const token = await nativeSignIn(kit)
    expect(isSessionBearerToken(decodeURIComponent(token))).toBe(true)

    const viaBearer = (await (await kit.call('/get-session', { bearer: token })).json()) as { user: { email: string }; session: { id: string } } | null
    expect(viaBearer).toMatchObject({ user: { email: EMAIL } })
    expect(kit.db.session).toHaveLength(1)
    expect(viaBearer!.session.id).toBe(kit.db.session![0]!.id)
  })

  it('serves the guard the same session through the api', async () => {
    const kit = setUp()
    const token = await nativeSignIn(kit)
    const found = await runInSessionTokenScope(() => kit.auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) }))
    expect(found?.user.email).toBe(EMAIL)
  })

  it('a server-side revoke ends the token on its next use', async () => {
    const kit = setUp()
    const token = await nativeSignIn(kit)
    expect(await (await kit.call('/get-session', { bearer: token })).json()).not.toBeNull()

    kit.db.session!.length = 0 // revoked on the server: "sign out everywhere", a password change, the account deleted

    expect(await (await kit.call('/get-session', { bearer: token })).json()).toBeNull()
    const found = await runInSessionTokenScope(() => kit.auth.api.getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) }))
    expect(found).toBeNull()
  })

  it('an expired session does not open through the bearer either', async () => {
    const kit = setUp()
    const token = await nativeSignIn(kit)
    kit.db.session![0]!.expiresAt = new Date(Date.now() - 1000)
    expect(await (await kit.call('/get-session', { bearer: token })).json()).toBeNull()
  })

  it('opens nothing for a token the server did not sign, nor for the bare random token', async () => {
    const kit = setUp()
    const token = await nativeSignIn(kit)
    const bare = decodeURIComponent(token).split('.')[0]!
    for (const forged of [bare, `${bare}.forgedsignature`, 'not-a-token', `${bare}.${decodeURIComponent(token).split('.')[1]!}x`]) {
      expect(await (await kit.call('/get-session', { bearer: forged })).json(), forged).toBeNull()
    }
  })

  it('the bearer helpers read the header and the shape', () => {
    expect(bearerTokenOf('Bearer abc.def')).toBe('abc.def')
    expect(bearerTokenOf('Basic abc')).toBeUndefined()
    expect(bearerTokenOf(undefined)).toBeUndefined()
    expect(isSessionBearerToken('abc.def')).toBe(true)
    expect(isSessionBearerToken('abc')).toBe(false)
    expect(isSessionBearerToken('a.b.c')).toBe(false)
    expect(isSessionBearerToken('.def')).toBe(false)
  })

  it('the app’s URL scheme is a trusted redirect target', () => {
    expect(mergeTrustedOrigins(['https://a.example'], 'https://web.example/x')).toEqual(['https://a.example', 'https://web.example', NATIVE_APP_SCHEME_ORIGIN])
  })
})
