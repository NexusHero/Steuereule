// ADR-0122 / #669 review: the social sign-in of the native app runs through the product's own better-auth options
// (bearer, scope and native sign-in plugins), rows in memory, Google's token endpoint faked. The app asks for the
// address with its PKCE challenge, the system browser opens it, the callback hands the app a one-time code, and only
// the code with the verifier opens the session.
import { randomBytes } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { APP_PLATFORM_HEADER } from '@steuereule/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildOptions } from '../src/auth/better-auth.js'
import type { EmailSender } from '../src/mail/email-sender.js'
import { runInSessionTokenScope } from '../src/session/hashed-session-token-adapter.js'
import {
  challengeOf,
  NATIVE_SIGN_IN_CHALLENGE_HEADER,
  NATIVE_SIGN_IN_CODE_PARAM,
  NATIVE_SIGN_IN_UNBOUND_ERROR,
  openToken,
  sealToken,
} from '../src/auth/native-sign-in.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'

const API = 'http://localhost:3000'
const WEB = 'http://localhost:8081'
const APP_CALLBACK = `${WEB}/app/auth-callback`

function unsignedJwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'none', typ: 'JWT' })}.${part(claims)}.`
}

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
    secret: 'native-sign-in-secret-at-least-32-characters',
    baseUrl: API,
    webAppUrl: WEB,
    trustedOrigins: [],
    emailSender,
    rateLimitStorage: createResettableRateLimitStorage({ redisUrl: '' }),
    databaseAdapter: memoryAdapter(db),
    googleClientId: 'native-test.apps.googleusercontent.com',
    googleClientSecret: 'GOCSPX-native-test',
  })
  const auth = betterAuth({ ...options, rateLimit: { enabled: false }, plugins: (options.plugins ?? []).filter((plugin) => plugin.id !== 'have-i-been-pwned') })
  const handle = (request: Request): Promise<Response> => runInSessionTokenScope(() => auth.handler(request))
  return { db, auth, handle }
}

/** Google's token endpoint answers any code with an id token for one person. */
function fakeGoogle(): void {
  const realFetch = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const idToken = unsignedJwt({ sub: 'google-sub-1', email: 'native-social@example.com', email_verified: true, name: 'Native Social', iss: 'https://accounts.google.com', aud: 'native-test.apps.googleusercontent.com' })
      return new Response(JSON.stringify({ access_token: 'at', id_token: idToken, token_type: 'Bearer', expires_in: 3600 }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return realFetch(input, init)
  })
}

afterEach(() => vi.restoreAllMocks())

const cookiesOf = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0]!)
    .filter((pair) => !pair.endsWith('='))
    .join('; ')

/** The app: asks for the address with its own fetch (no Origin, its platform, no cookie). */
async function appAsksForAddress(kit: ReturnType<typeof setUp>, challenge: string | undefined): Promise<Response> {
  return kit.handle(
    new Request(`${API}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [APP_PLATFORM_HEADER]: 'ios', ...(challenge ? { [NATIVE_SIGN_IN_CHALLENGE_HEADER]: challenge } : {}) },
      body: JSON.stringify({ provider: 'google', callbackURL: APP_CALLBACK, errorCallbackURL: APP_CALLBACK, disableRedirect: true }),
    }),
  )
}

/** The system browser: opens the address, follows to the provider, comes back to the callback. Answers the app's redirect. */
async function browserRuns(kit: ReturnType<typeof setUp>, address: string): Promise<{ redirect: URL; browserCookies: string }> {
  const start = await kit.handle(new Request(address))
  expect(start.status).toBe(302)
  const provider = new URL(start.headers.get('location')!)
  expect(provider.origin).toBe('https://accounts.google.com')
  const browserCookies = cookiesOf(start)
  const callback = await kit.handle(
    new Request(`${API}/api/auth/callback/google?state=${provider.searchParams.get('state')}&code=provider-code`, { headers: { cookie: browserCookies } }),
  )
  expect(callback.status).toBe(302)
  return { redirect: new URL(callback.headers.get('location')!), browserCookies: cookiesOf(callback) }
}

async function exchange(kit: ReturnType<typeof setUp>, code: string, verifier: string): Promise<Response> {
  return kit.handle(
    new Request(`${API}/api/auth/native/sign-in/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [APP_PLATFORM_HEADER]: 'ios' },
      body: JSON.stringify({ code, verifier }),
    }),
  )
}

const newVerifier = (): string => randomBytes(32).toString('base64url')

describe('the social sign-in of the native app (ADR-0122)', () => {
  it('ends with a code that only the app holding the verifier can trade for its session', async () => {
    fakeGoogle()
    const kit = setUp()
    const verifier = newVerifier()

    const asked = await appAsksForAddress(kit, challengeOf(verifier))
    expect(asked.status).toBe(200)
    // The state cookie is not in the app's jar: it goes to the browser through the start address.
    expect(asked.headers.getSetCookie().some((line) => line.includes('.state='))).toBe(false)
    const { url } = (await asked.json()) as { url: string }
    expect(url.startsWith(`${API}/api/auth/native/sign-in/start?handle=`)).toBe(true)

    const { redirect, browserCookies } = await browserRuns(kit, url)
    expect(`${redirect.origin}${redirect.pathname}`).toBe(APP_CALLBACK)
    expect(redirect.searchParams.has('token')).toBe(false)
    const code = redirect.searchParams.get(NATIVE_SIGN_IN_CODE_PARAM)!
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    // The browser keeps no session of its own.
    expect(browserCookies).not.toContain('session_token')

    // A wrong verifier opens nothing, and spends the code.
    expect((await exchange(kit, code, newVerifier())).status).toBe(401)
    expect((await exchange(kit, code, verifier)).status).toBe(401)
  })

  it('hands the session token to the app that started the sign-in, once', async () => {
    fakeGoogle()
    const kit = setUp()
    const verifier = newVerifier()
    const { url } = (await (await appAsksForAddress(kit, challengeOf(verifier))).json()) as { url: string }
    const { redirect } = await browserRuns(kit, url)
    const code = redirect.searchParams.get(NATIVE_SIGN_IN_CODE_PARAM)!

    const traded = await exchange(kit, code, verifier)
    expect(traded.status).toBe(200)
    const token = traded.headers.get('set-auth-token')!
    expect(token).toContain('.')

    const session = await kit.handle(new Request(`${API}/api/auth/get-session`, { headers: { authorization: `Bearer ${token}`, [APP_PLATFORM_HEADER]: 'ios' } }))
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe('native-social@example.com')
    expect((await exchange(kit, code, verifier)).status).toBe(401)
  })

  it('refuses to start a sign-in to the app without a challenge', async () => {
    const kit = setUp()
    const asked = await appAsksForAddress(kit, undefined)
    expect(asked.status).toBe(400)
    expect(await asked.json()).toMatchObject({ code: 'NATIVE_SIGN_IN_CHALLENGE_REQUIRED' })
  })

  it('opens a start address once', async () => {
    fakeGoogle()
    const kit = setUp()
    const { url } = (await (await appAsksForAddress(kit, challengeOf(newVerifier()))).json()) as { url: string }
    expect((await kit.handle(new Request(url))).status).toBe(302)
    expect((await kit.handle(new Request(url))).status).toBe(400)
  })

  it('leaves the web sign-in as it was: the address goes straight to the provider', async () => {
    const kit = setUp()
    const response = await kit.handle(
      new Request(`${API}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: WEB },
        body: JSON.stringify({ provider: 'google', callbackURL: `${WEB}/` }),
      }),
    )
    expect(response.status).toBe(200)
    expect(new URL(((await response.json()) as { url: string }).url).origin).toBe('https://accounts.google.com')
  })

  it('treats only the exact sign-in link as the app: a custom scheme or a look-alike path is no app target', async () => {
    const kit = setUp()
    for (const callbackURL of ['steuereule://auth-callback', `${WEB}/app/auth-callback-x`, `${WEB}/app/auth-callback#x`]) {
      const response = await kit.handle(
        new Request(`${API}/api/auth/sign-in/social`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', [APP_PLATFORM_HEADER]: 'ios', [NATIVE_SIGN_IN_CHALLENGE_HEADER]: challengeOf(newVerifier()) },
          body: JSON.stringify({ provider: 'google', callbackURL, disableRedirect: true }),
        }),
      )
      // Not the app's link: either refused as a redirect target, or a plain web sign-in straight to the provider.
      if (response.status === 200) expect(new URL(((await response.json()) as { url: string }).url).origin).toBe('https://accounts.google.com')
      else expect(response.status).toBe(403)
    }
  })

  it('names the error when the redirect to the app comes from a sign-in the app did not start', () => {
    expect(NATIVE_SIGN_IN_UNBOUND_ERROR).toBe('native_sign_in_unbound')
  })
})

describe('the sealed session token of a code', () => {
  it('opens with its own code and with no other', () => {
    const code = randomBytes(32).toString('base64url')
    const sealed = sealToken(code, 'token.signature')
    expect(openToken(code, sealed)).toBe('token.signature')
    expect(openToken(randomBytes(32).toString('base64url'), sealed)).toBeNull()
    expect(openToken(code, 'garbage')).toBeNull()
    // A shortened tag is refused, not checked at the shorter length.
    const [iv, tag, body] = sealed.split('.')
    expect(openToken(code, [iv, Buffer.from(tag!, 'base64url').subarray(0, 4).toString('base64url'), body].join('.'))).toBeNull()
  })
})
