import { type ExecutionContext } from '@nestjs/common'
import { ForbiddenError } from '../src/common/domain-error.js'
import { describe, expect, it } from 'vitest'
import { OriginCsrfGuard } from '../src/auth/origin-csrf.guard.js'
import { resolveCookieSameSite } from '../src/auth/better-auth.js'
import { GUEST_CREATION_TOTAL_LIMIT, UserContextGuard } from '../src/auth/user-context.guard.js'
import { GUEST_SESSION_COOKIE, signGuestSession } from '../src/session/guest-session.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import type { BetterAuthBundle } from '../src/auth/auth.tokens.js'
import { UploadAdmission } from '../src/receipt/upload-admission.js'

// ADR-0103 vulnerability 1 — origin-based CSRF for the `/v1` controllers. The session cookie is
// SameSite=None (ADR-0011), so a cross-site page can send a credentialed request; CORS only stops it
// reading the reply. These prove the guard refuses a forged cross-site Origin and lets the real clients
// through — the control's "break it" proof (ADR-0021).

const TRUSTED = ['https://app.steuereule.de', 'https://allowed.example.com']

function makeContext(
  method: string,
  headers: Record<string, string | undefined> = {},
): ExecutionContext {
  const request = { method, headers }
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
  } as unknown as ExecutionContext
}

describe('OriginCsrfGuard', () => {
  const guard = new OriginCsrfGuard(TRUSTED)

  it('rejects a state-changing request from a disallowed Origin (the CSRF attack)', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const context = makeContext(method, { origin: 'https://evil.example.com' })
      expect(() => guard.canActivate(context)).toThrow(ForbiddenError)
    }
  })

  it('allows a state-changing request from a trusted Origin (the real web app)', () => {
    const context = makeContext('POST', { origin: 'https://allowed.example.com' })
    expect(guard.canActivate(context)).toBe(true)
  })

  it('allows a bearer-authenticated request regardless of Origin (the MCP/OAuth path carries no cookie)', () => {
    const context = makeContext('POST', { origin: 'https://evil.example.com', authorization: 'Bearer some-token' })
    expect(guard.canActivate(context)).toBe(true)
  })

  it('allows a state-changing request with no Origin header (a native app / server-to-server client)', () => {
    const context = makeContext('POST', {})
    expect(guard.canActivate(context)).toBe(true)
  })

  it('never blocks safe methods, even from a disallowed Origin', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const context = makeContext(method, { origin: 'https://evil.example.com' })
      expect(guard.canActivate(context)).toBe(true)
    }
  })

  it('the native app’s signed session token is exempt like any bearer: it has no ambient cookie to ride on (ADR-0122)', () => {
    const context = makeContext('POST', { authorization: 'Bearer rawsessiontoken.c2lnbmF0dXJl' })
    expect(guard.canActivate(context)).toBe(true)
  })

  it('a forged Origin does not get in by wearing a bearer-looking but non-Bearer Authorization header', () => {
    // Only a real `Bearer ` prefix exempts; `Basic`/garbage still faces the Origin check.
    const context = makeContext('POST', { origin: 'https://evil.example.com', authorization: 'Basic abc' })
    expect(() => guard.canActivate(context)).toThrow(ForbiddenError)
  })

  it('rejects a state-changing request without Origin when Sec-Fetch-Site is cross-site (browser stripped Origin)', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const context = makeContext(method, { 'sec-fetch-site': 'cross-site' })
      expect(() => guard.canActivate(context)).toThrow(ForbiddenError)
    }
  })

  it('allows a state-changing request without Origin when Sec-Fetch-Site is same-origin or absent', () => {
    expect(guard.canActivate(makeContext('POST', { 'sec-fetch-site': 'same-origin' }))).toBe(true)
    expect(guard.canActivate(makeContext('POST', { 'sec-fetch-site': 'none' }))).toBe(true)
  })
})

describe('resolveCookieSameSite', () => {
  it('returns lax when baseUrl and webAppUrl share the same origin', () => {
    expect(resolveCookieSameSite('https://app.steuereule.de', 'https://app.steuereule.de/login', {})).toBe('lax')
    expect(resolveCookieSameSite('http://localhost:3000', 'http://localhost:3000', {})).toBe('lax')
  })

  it('returns none when baseUrl and webAppUrl are on different origins or ports', () => {
    expect(resolveCookieSameSite('http://localhost:3000', 'http://localhost:8081', {})).toBe('none')
    expect(resolveCookieSameSite('https://api.steuereule.de', 'https://app.steuereule.de', {})).toBe('none')
    expect(resolveCookieSameSite(undefined, undefined, {})).toBe('none')
  })

  it('respects explicit COOKIE_SAME_SITE override', () => {
    expect(resolveCookieSameSite('https://api.steuereule.de', 'https://app.steuereule.de', { COOKIE_SAME_SITE: 'lax' })).toBe('lax')
    expect(resolveCookieSameSite('https://app.steuereule.de', 'https://app.steuereule.de', { COOKIE_SAME_SITE: 'none' })).toBe('none')
  })
})

describe('Shared Redis guest-creation ceiling & distributed upload slot protection', () => {
  it('enforces GUEST_CREATION_TOTAL_LIMIT across distinct IP addresses on state-changing guest requests', async () => {
    process.env.GUEST_SESSION_SECRET = 'test-secret-for-guest-flood'
    const storage = createResettableRateLimitStorage({ redisUrl: '' })
    const bundle: BetterAuthBundle = {
      auth: { api: { getSession: async () => null }, options: { baseURL: 'https://api.example.test' } } as unknown as BetterAuthBundle['auth'],
      sessionCookieName: 'better-auth.session_token',
      enabledSocialProviders: [],
      rateLimitStorage: storage,
    }
    const guard = new UserContextGuard(bundle, {
      findOpaqueToken: async () => null,
      findClient: async () => null,
      hasConsent: async () => false,
    })

    // Exhaust all but 1 of the global total budget directly in shared storage
    await storage.consume('guest-new:all', GUEST_CREATION_TOTAL_LIMIT, GUEST_CREATION_TOTAL_LIMIT.max - 1)

    const makeGuestWrite = (ip: string, cookies: Record<string, string | undefined> = {}) => {
      const request: Record<string, unknown> = { method: 'POST', ip, cookies, headers: {}, url: '/v1/profile' }
      const reply = { setCookie: () => undefined, header: () => undefined, clearCookie: () => undefined }
      const dummyController = () => undefined
      return {
        getClass: () => dummyController,
        switchToHttp: () => ({ getRequest: () => request, getResponse: () => reply }),
      } as unknown as ExecutionContext
    }

    // The 2000th new guest from a fresh IP passes
    await expect(guard.canActivate(makeGuestWrite('198.51.100.1'))).resolves.toBe(true)
    // The 2001st new guest from a completely different IP is refused by the shared ceiling
    await expect(guard.canActivate(makeGuestWrite('198.51.100.2'))).rejects.toThrow('Zu viele Änderungen ohne Konto')
    // An already-established guest with a verified cookie can still write
    const existingCookie = signGuestSession('existing-guest-id', 'test-secret-for-guest-flood')
    await expect(guard.canActivate(makeGuestWrite('198.51.100.3', { [GUEST_SESSION_COOKIE]: existingCookie }))).resolves.toBe(true)
  })

  it('UploadAdmission.acquireShared enforces a shared per-key hold across instances sharing rateLimitStorage', async () => {
    const sharedStorage = createResettableRateLimitStorage({ redisUrl: '' })
    const bundle = { rateLimitStorage: sharedStorage } as unknown as BetterAuthBundle
    const instanceA = new UploadAdmission(bundle)
    const instanceB = new UploadAdmission(bundle)

    const releaseA = await instanceA.acquireShared('ip:203.0.113.50', 'holder-a')
    // A second concurrent upload for the same key on another instance is refused via shared storage
    await expect(instanceB.acquireShared('ip:203.0.113.50', 'holder-b')).rejects.toMatchObject({ code: 'UPLOAD_BUSY' })

    await releaseA()
    // Once released, instanceB can acquire the shared slot
    const releaseB = await instanceB.acquireShared('ip:203.0.113.50', 'holder-b')
    await releaseB()
  })
})
