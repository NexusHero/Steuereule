import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import { getCookies } from 'better-auth/cookies'
import { clearSessionCookies } from '../src/auth/clear-session-cookies.js'
import type { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { createBetterAuth, OAUTH_REGISTRATION_RATE_LIMIT } from '../src/auth/better-auth.js'
import { CLIENT_IP_HEADER } from '../src/auth/client-ip.js'
import { SESSION_IDLE_EXPIRES_IN_SECONDS, SESSION_UPDATE_AGE_SECONDS } from '../src/session/session-lifetime.js'
import { resolveAppleBundleId, resolveAppleClientId, resolveAppleClientSecret, resolveAppleSignInEnabled, resolveBetterAuthSecret, resolveBetterAuthUrl, resolveGoogleClientId, resolveGoogleClientSecret } from '../src/auth/better-auth-env.js'
import type { EmailSender } from '../src/mail/email-sender.js'

function fakeEmailSender(): EmailSender {
  return { sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendExistingAccountNotice: vi.fn(), sendUnverifiedAccountWarning: vi.fn(), sendReminder: vi.fn() }
}

describe('resolveBetterAuthSecret', () => {
  it('returns the configured BETTER_AUTH_SECRET when set', () => {
    expect(resolveBetterAuthSecret({ BETTER_AUTH_SECRET: 'configured-secret' })).toBe('configured-secret')
  })

  it('falls back to the dev-only secret outside production', () => {
    expect(resolveBetterAuthSecret({ NODE_ENV: 'test' })).toMatch(/dev-only/)
  })

  it('refuses to fall back to a default secret in production', () => {
    expect(() => resolveBetterAuthSecret({ NODE_ENV: 'production' })).toThrow(/BETTER_AUTH_SECRET must be set/)
  })
})

describe('resolveBetterAuthUrl', () => {
  it('returns the configured BETTER_AUTH_URL when set', () => {
    expect(resolveBetterAuthUrl({ BETTER_AUTH_URL: 'https://api.example.com' })).toBe('https://api.example.com')
  })

  it('falls back to a localhost dev URL outside production', () => {
    expect(resolveBetterAuthUrl({ NODE_ENV: 'test' })).toMatch(/^http:\/\/localhost/)
  })

  it('refuses to fall back to a default URL in production', () => {
    expect(() => resolveBetterAuthUrl({ NODE_ENV: 'production' })).toThrow(/BETTER_AUTH_URL must be set/)
  })
})

describe('createBetterAuth', () => {
  it('expires the HTTPS session, remember marker and cached chunks with their original cross-site attributes', async () => {
    const bundle = createBetterAuth({
      prisma: {} as PrismaClient, secret: 'test-secret', baseUrl: 'https://api.example.test',
      webAppUrl: 'https://web.example.test', trustedOrigins: [], emailSender: fakeEmailSender(),
    })
    const { sessionData, dontRememberToken } = getCookies(bundle.auth.options)
    const names = [bundle.sessionCookieName, sessionData.name, sessionData.name + '.0', dontRememberToken.name]
    const app = Fastify()
    await app.register(cookie)
    app.get('/', (req, reply) => {
      clearSessionCookies(reply, bundle, req.cookies)
      return reply.code(204).send()
    })
    try {
      const result = await app.inject({ url: '/', cookies: Object.fromEntries([...names, sessionData.name + '.other'].map(n => [n, 'old'])) })
      expect(result.statusCode).toBe(204)
      const headers = [result.headers['set-cookie']].flat()
      expect(headers).toHaveLength(names.length)
      for (const name of names) {
        const value = headers.find(header => header?.startsWith(name + '='))
        expect(value).toContain('Max-Age=0')
        expect(value).toMatch(/; Secure(?:;|$)/)
        expect(value).toContain('SameSite=None')
        expect(value).toContain('Path=/')
      }
    } finally {
      await app.close()
    }
  })

  function sessionCookieNameFor(baseUrl: string): string {
    return createBetterAuth({
      prisma: {} as PrismaClient,
      secret: 'test-secret',
      baseUrl,
      webAppUrl: 'http://localhost:8081',
      trustedOrigins: [],
      emailSender: fakeEmailSender(),
    }).sessionCookieName
  }

  it('uses the __Secure- cookie prefix behind https', () => {
    const name = sessionCookieNameFor('https://api.steuereule.de')

    expect(name).toBe('__Secure-better-auth.session_token')
  })

  it('drops the __Secure- prefix on plain http, which Safari refuses to store for localhost', () => {
    const name = sessionCookieNameFor('http://localhost:3000')

    expect(name).toBe('better-auth.session_token')
  })

  it('exposes a real Auth instance whose handler is a Web-Fetch (Request) => Response function', () => {
    const { auth } = createBetterAuth({
      prisma: {} as PrismaClient,
      secret: 'test-secret',
      baseUrl: 'http://localhost:3000',
      webAppUrl: 'http://localhost:8081',
      trustedOrigins: [],
      emailSender: fakeEmailSender(),
    })

    expect(typeof auth.handler).toBe('function')
    expect(typeof auth.api.getSession).toBe('function')
  })
})

describe('resolveGoogleClientId', () => {
  it('returns the configured GOOGLE_CLIENT_ID when set', () => {
    expect(resolveGoogleClientId({ GOOGLE_CLIENT_ID: 'real-client-id.apps.googleusercontent.com' })).toBe(
      'real-client-id.apps.googleusercontent.com',
    )
  })

  it('falls back to the dev-only placeholder outside production', () => {
    expect(resolveGoogleClientId({ NODE_ENV: 'test' })).toMatch(/dev-only-google-client-id/)
  })

  it('returns undefined in production when not set (Google sign-in disabled)', () => {
    expect(resolveGoogleClientId({ NODE_ENV: 'production' })).toBeUndefined()
  })
})

describe('resolveGoogleClientSecret', () => {
  it('returns the configured GOOGLE_CLIENT_SECRET when set', () => {
    expect(resolveGoogleClientSecret({ GOOGLE_CLIENT_SECRET: 'GOCSPX-real-secret' })).toBe('GOCSPX-real-secret')
  })

  it('falls back to the dev-only placeholder outside production', () => {
    expect(resolveGoogleClientSecret({ NODE_ENV: 'test' })).toMatch(/dev-only-google-client-secret/)
  })

  it('returns undefined in production when not set (Google sign-in disabled)', () => {
    expect(resolveGoogleClientSecret({ NODE_ENV: 'production' })).toBeUndefined()
  })
})

// REQ-008 capability probe: the login screen must know whether Google sign-in is
// genuinely available *before* offering it, so it can stay silent instead of showing a
// button whose every press ends in "provider not found". The bundle reports the exact
// `socialProviders` object handed to better-auth — not a second read of the env — so the
// probe can never claim a provider the server would reject.
describe('createBetterAuth — enabledSocialProviders', () => {
  const base = {
    prisma: {} as PrismaClient,
    secret: 'test-secret-at-least-32-characters-long!!',
    baseUrl: 'http://localhost:3000',
    webAppUrl: 'http://localhost:8081',
    trustedOrigins: ['http://localhost:3000'],
    emailSender: fakeEmailSender(),
  }

  it('reports google when both credentials are provided', () => {
    const bundle = createBetterAuth({ ...base, googleClientId: 'id', googleClientSecret: 'secret' })
    expect(bundle.enabledSocialProviders).toEqual(['google'])
  })

  it('reports nothing when the credentials are absent — the unconfigured deployment', () => {
    const bundle = createBetterAuth({ ...base, googleClientId: undefined, googleClientSecret: undefined })
    expect(bundle.enabledSocialProviders).toEqual([])
  })

  it('reports nothing when only one half of the pair is set (a half-configured provider is not usable)', () => {
    const bundle = createBetterAuth({ ...base, googleClientId: 'id', googleClientSecret: undefined })
    expect(bundle.enabledSocialProviders).toEqual([])
  })

  // REQ-008 (Apple half) — the flag-flip condition. Apple is triple-gated: the feature flag
  // AND both credentials. A flag alone (no credentials) must not light the button, credentials
  // alone (no flag) must not light it either — the flag is the honest "not yet" until an Apple
  // Developer account + a shipped iOS build exist. Google is unaffected throughout.
  it('keeps Apple off when the flag is false, even with credentials present', () => {
    const bundle = createBetterAuth({ ...base, appleSignInEnabled: false, appleClientId: 'id', appleClientSecret: 'secret' })
    expect(bundle.enabledSocialProviders).toEqual([])
  })

  it('keeps Apple off when the flag is true but credentials are absent', () => {
    const bundle = createBetterAuth({ ...base, appleSignInEnabled: true, appleClientId: undefined, appleClientSecret: undefined })
    expect(bundle.enabledSocialProviders).toEqual([])
  })

  it('lights Apple only when the flag flips on AND both credentials exist', () => {
    const bundle = createBetterAuth({ ...base, appleSignInEnabled: true, appleClientId: 'id', appleClientSecret: 'secret' })
    expect(bundle.enabledSocialProviders).toEqual(['apple'])
  })

  // ADR-0122: the app signs in with the identity token Apple issues for its bundle id; the web with the Services ID.
  // Both are configuration only: the bundle id changes the audience, never whether Apple is on.
  it('takes the app’s bundle id as the audience of the native identity token, and does not light Apple by itself', () => {
    const on = createBetterAuth({ ...base, appleSignInEnabled: true, appleClientId: 'id', appleClientSecret: 'secret', appleBundleIdentifier: 'de.steuereule.app' })
    expect(on.enabledSocialProviders).toEqual(['apple'])
    expect((on.auth.options.socialProviders as { apple?: { appBundleIdentifier?: string } }).apple?.appBundleIdentifier).toBe('de.steuereule.app')
    const off = createBetterAuth({ ...base, appleSignInEnabled: false, appleClientId: 'id', appleClientSecret: 'secret', appleBundleIdentifier: 'de.steuereule.app' })
    expect(off.enabledSocialProviders).toEqual([])
    const noBundle = createBetterAuth({ ...base, appleSignInEnabled: true, appleClientId: 'id', appleClientSecret: 'secret' })
    expect((noBundle.auth.options.socialProviders as { apple?: { appBundleIdentifier?: string } }).apple?.appBundleIdentifier).toBeUndefined()
  })

  it('keeps Google green alongside a flipped-on Apple', () => {
    const bundle = createBetterAuth({
      ...base,
      googleClientId: 'gid',
      googleClientSecret: 'gsecret',
      appleSignInEnabled: true,
      appleClientId: 'aid',
      appleClientSecret: 'asecret',
    })
    expect(bundle.enabledSocialProviders).toEqual(['google', 'apple'])
  })
})

describe('resolveAppleBundleId', () => {
  it('reads APPLE_BUNDLE_ID, and is undefined when unset or blank', () => {
    expect(resolveAppleBundleId({ APPLE_BUNDLE_ID: ' de.steuereule.app ' })).toBe('de.steuereule.app')
    expect(resolveAppleBundleId({})).toBeUndefined()
    expect(resolveAppleBundleId({ APPLE_BUNDLE_ID: '  ' })).toBeUndefined()
  })
})

describe('resolveAppleSignInEnabled', () => {
  it('is off by default — never lit by a credentials-less or absent-flag deployment', () => {
    expect(resolveAppleSignInEnabled({})).toBe(false)
    expect(resolveAppleSignInEnabled({ APPLE_SIGN_IN_ENABLED: 'false' })).toBe(false)
    expect(resolveAppleSignInEnabled({ APPLE_SIGN_IN_ENABLED: '1' })).toBe(false)
  })

  it('is on only on the explicit opt-in value', () => {
    expect(resolveAppleSignInEnabled({ APPLE_SIGN_IN_ENABLED: 'true' })).toBe(true)
  })
})

describe('resolveAppleClientId / resolveAppleClientSecret', () => {
  it('returns explicit values and nothing else (no dev-only fallback — Apple is gated off)', () => {
    expect(resolveAppleClientId({ APPLE_CLIENT_ID: 'com.steuereule.app' })).toBe('com.steuereule.app')
    expect(resolveAppleClientId({ NODE_ENV: 'test' })).toBeUndefined()
    expect(resolveAppleClientSecret({ APPLE_CLIENT_SECRET: 'signed-jwt' })).toBe('signed-jwt')
    expect(resolveAppleClientSecret({})).toBeUndefined()
  })
})

describe('OAuth 2.1 Provider plugin (ADR-0052 §4, Issue #385)', () => {
  const base = {
    prisma: {} as PrismaClient,
    secret: 'test-secret-at-least-32-characters-long!!',
    baseUrl: 'http://localhost:3000',
    webAppUrl: 'http://localhost:8081',
    trustedOrigins: ['http://localhost:3000'],
    emailSender: fakeEmailSender(),
  }

  it('registers the oauth-provider plugin with required scopes and 15m token expiry', () => {
    const bundle = createBetterAuth(base)
    const options = bundle.auth.options
    const plugin = options.plugins?.find((p) => p.id === 'oauth-provider') as any
    expect(plugin).toBeDefined()
    expect(plugin.options.scopes).toContain('steuerdaten:read')
    expect(plugin.options.scopes).toContain('steuerdaten:write')
    expect(plugin.options.scopes).toContain('belege:write')
    expect(plugin.options.scopes).toContain('zahllink:read')
    expect(plugin.options.accessTokenExpiresIn).toBe(900)
    expect(plugin.options.requirePKCE).toBe(true)
  })

  // A hosted assistant (Claude.ai) registers from its own servers: every user of it shares a few addresses.
  it('lets far more than ten clients register per hour from one address', () => {
    const rule = createBetterAuth(base).auth.options.rateLimit?.customRules?.['/oauth2/register'] as { window: number; max: number }
    expect(rule).toEqual(OAUTH_REGISTRATION_RATE_LIMIT)
    expect((rule.max * 3600) / rule.window).toBeGreaterThanOrEqual(500)
  })
})

// #350 — better-auth's built-in ceiling for the credential paths is 3 requests per 10 s; the product ceiling is 5.
// The assertion is on the limit applied to each path (the fifth request passes, the sixth is refused), through
// the real handler and the real path matching of better-auth — a rule key that matches nothing leaves the
// built-in 3 in force, and the fourth request would already be refused.
describe('createBetterAuth — the credential paths allow five requests per ten seconds (#350)', () => {
  const base = {
    prisma: {} as PrismaClient,
    secret: 'test-secret-at-least-32-characters-long!!',
    baseUrl: 'http://localhost:3000',
    webAppUrl: 'https://app.steuereule.de',
    trustedOrigins: ['http://localhost:3000'],
    emailSender: fakeEmailSender(),
  }
  const PATHS = ['/sign-in/email', '/sign-up/email', '/change-password', '/change-email'] as const

  it.each(PATHS)('%s: the fifth request in the window is not rate limited, the sixth is', async (path) => {
    const { auth } = createBetterAuth(base)
    const statuses: number[] = []
    for (let i = 0; i < 6; i += 1) {
      const response = await auth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', [CLIENT_IP_HEADER]: '203.0.113.7' },
          body: '{}',
        }),
      )
      statuses.push(response.status)
    }
    expect(statuses.slice(0, 5)).not.toContain(429)
    expect(statuses[5]).toBe(429)
  })
})

// ADR-0103 — session-security hardening config.
describe('createBetterAuth — session-security hardening (ADR-0103)', () => {
  const base = {
    prisma: {} as PrismaClient,
    secret: 'test-secret-at-least-32-characters-long!!',
    baseUrl: 'http://localhost:3000',
    webAppUrl: 'https://app.steuereule.de',
    trustedOrigins: ['https://allowed.example.com'],
    emailSender: fakeEmailSender(),
  }

  it('requires a 12-character minimum password, not 8 (vulnerability 4)', () => {
    const options = createBetterAuth(base).auth.options
    expect(options.emailAndPassword?.minPasswordLength).toBe(12)
  })

  it('requires a verified address to sign in, so sign-up answers a taken address like a free one (ADR-0109)', () => {
    const options = createBetterAuth(base).auth.options
    expect(options.emailAndPassword?.requireEmailVerification).toBe(true)
    expect(options.emailAndPassword?.onExistingUserSignUp).toBeTypeOf('function')
    // A verification link must not sign anyone in: whoever clicks it may not have chosen the password.
    expect(options.emailVerification?.autoSignInAfterVerification).toBeFalsy()
  })

  it('pins the sliding idle window and keeps freshAge 0 (ADR-0027) (vulnerability 2)', () => {
    const session = createBetterAuth(base).auth.options.session
    expect(session?.freshAge).toBe(0)
    expect(session?.expiresIn).toBe(SESSION_IDLE_EXPIRES_IN_SECONDS)
    expect(session?.updateAge).toBe(SESSION_UPDATE_AGE_SECONDS)
  })

  it('trusts the CORS origins and the web-app origin as one merged allowlist (ADR-0012 §5)', () => {
    const trusted = createBetterAuth(base).auth.options.trustedOrigins as string[]
    expect(trusted).toContain('https://allowed.example.com')
    expect(trusted).toContain('https://app.steuereule.de')
  })
})

describe('createBetterAuth — per-request cost (OPS-4)', () => {
  it('signs no JWT on every session lookup: nothing reads the set-auth-jwt header', () => {
    // UserContextGuard looks the session up on every request through auth.api.getSession. With the header on,
    // each lookup also read the signing key from the database, decrypted it and signed an EdDSA token that
    // the guard threw away. Assistant tokens are signed by the OAuth provider, not by this hook.
    const auth = createBetterAuth({
      prisma: {} as PrismaClient,
      secret: 'test-secret',
      baseUrl: 'http://localhost:3000',
      webAppUrl: 'http://localhost:8081',
      trustedOrigins: [],
      emailSender: fakeEmailSender(),
    }).auth
    const jwtPlugin = (auth.options.plugins ?? []).find((plugin) => plugin.id === 'jwt') as { options?: { disableSettingJwtHeader?: boolean } } | undefined
    expect(jwtPlugin?.options?.disableSettingJwtHeader).toBe(true)
  })
})
