import { type ExecutionContext } from '@nestjs/common'
import { ForbiddenError, UnauthenticatedError } from '../src/common/domain-error.js'
import { AcceptsAssistantToken } from '../src/auth/accepts-assistant-token.js'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createHash, generateKeyPairSync, sign as signWith } from 'node:crypto'
import { GUEST_SESSION_COOKIE, signGuestSession } from '../src/session/guest-session.js'
import {
  AUTH_CONTEXT_REQUEST_KEY,
  EMAIL_VERIFIED_REQUEST_KEY,
  USER_ID_KIND_REQUEST_KEY,
  USER_ID_REQUEST_KEY,
  UserContextGuard,
} from '../src/auth/user-context.guard.js'
import { SESSION_ABSOLUTE_MAX_AGE_MS } from '../src/session/session-lifetime.js'
import { PUBLIC_ROUTE } from '../src/auth/public-route.js'
import { ALLOW_WITHOUT_SECOND_FACTOR, SECOND_FACTOR_SETUP_REQUIRED_CODE } from '../src/auth/second-factor-policy.js'
import type { BetterAuthBundle } from '../src/auth/auth.tokens.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import type { AssistantClient, BearerTokenRepository } from '../src/session/bearer-token.repository.js'

function fakeTokens(overrides: Partial<Record<keyof BearerTokenRepository, Mock>> = {}) {
  return {
    findOpaqueToken: overrides.findOpaqueToken ?? vi.fn().mockResolvedValue(null),
    findClient: overrides.findClient ?? vi.fn().mockResolvedValue(null),
    hasConsent: overrides.hasConsent ?? vi.fn().mockResolvedValue(false),
  } satisfies BearerTokenRepository
}

const SECRET = 'test-secret'
const SESSION_COOKIE_NAME = 'better-auth.session_token'

@AcceptsAssistantToken()
class McpLikeController {
  readonly kind = 'mcp'
}
class OrdinaryController {
  readonly kind = 'ordinary'
}

// A bearer token is only looked at on the MCP endpoint; cookies and guests are tested on an ordinary controller,
// because the MCP endpoint refuses every request without a token (beta P4, MCP-9).
function makeContext(cookies: Record<string, string | undefined>, headers: Record<string, string | undefined> = {}, controller: object = headers.authorization ? McpLikeController : OrdinaryController, url = '/mcp') {
  const request: Record<string, unknown> = { cookies, headers, url }
  const setCookie = vi.fn()
  const header = vi.fn()
  const clearCookie = vi.fn()
  const reply = { setCookie, header, clearCookie }
  const context = {
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => reply,
    }),
  } as unknown as ExecutionContext
  return { context, request, setCookie, header, clearCookie }
}

interface FakeAccountState {
  readonly providers?: readonly string[]
  readonly twoFactorEnabled?: boolean
}

function makeBetterAuthBundle(getSession: Mock, account: FakeAccountState = {}): BetterAuthBundle {
  const internalAdapter = {
    findAccounts: vi.fn().mockResolvedValue((account.providers ?? ['credential']).map((providerId) => ({ providerId }))),
    // An account has the factor unless a test says otherwise; the rule itself is tested below.
    findUserById: vi.fn().mockResolvedValue({ twoFactorEnabled: account.twoFactorEnabled ?? true }),
  }
  return {
    // `api.getSession` and the account lookups of the second-factor rule are all the guard calls — the rest of
    // `Auth` is irrelevant to this unit test, so it's deliberately left out of the fake shape.
    auth: { api: { getSession }, $context: Promise.resolve({ internalAdapter }), options: { baseURL: 'https://api.example.test' } } as unknown as BetterAuthBundle['auth'],
    sessionCookieName: SESSION_COOKIE_NAME,
    // The guard never reads this; it belongs to the capability probe (REQ-008).
    enabledSocialProviders: [],
    rateLimitStorage: createResettableRateLimitStorage(),
  }
}

describe('UserContextGuard', () => {
  beforeEach(() => {
    process.env.GUEST_SESSION_SECRET = SECRET
    process.env.NODE_ENV = 'test'
  })

  // MCP-9, H2-27: an MCP client before sign-in gets the pointer to the sign-in, never a guest identity.
  it('on the MCP endpoint answers a request without a token with 401 and WWW-Authenticate, and makes no guest', async () => {
    const touch = vi.fn().mockResolvedValue(undefined)
    const getSession = vi.fn()
    const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens(), { seen: vi.fn(), touch } as never)
    for (const [url, resource] of [['/mcp', '/mcp'], ['/mcp/messages?sessionId=x', '/mcp/sse'], ['/mcp/sse', '/mcp/sse']] as const) {
      const { context, request, setCookie, header } = makeContext({}, {}, McpLikeController, url)
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthenticatedError)
      expect(header).toHaveBeenCalledWith('WWW-Authenticate', `Bearer resource_metadata="https://api.example.test/.well-known/oauth-protected-resource${resource}"`)
      expect(setCookie).not.toHaveBeenCalled()
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
    }
    // Not even a session cookie of the user's browser makes it a user request there.
    const withCookie = makeContext({ [SESSION_COOKIE_NAME]: 'sess' }, {}, McpLikeController)
    await expect(guard.canActivate(withCookie.context)).rejects.toBeInstanceOf(UnauthenticatedError)
    expect(getSession).not.toHaveBeenCalled()
    expect(touch).not.toHaveBeenCalled()
  })

  // MCP-14: an invalid or expired token on the MCP endpoint says so in the challenge, so a client refreshes.
  it('names invalid_token in the challenge when the MCP endpoint refuses a token', async () => {
    const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), fakeTokens())
    const { context, header } = makeContext({}, { authorization: 'Bearer nonexistent-token' })
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthenticatedError)
    expect(header).toHaveBeenCalledWith('WWW-Authenticate', expect.stringContaining('error="invalid_token"'))
  })

  it('trusts a valid signed guest cookie and does not mint a new one (no better-auth session cookie present)', async () => {
    const getSession = vi.fn()
    const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
    const existingUserId = 'existing-user'
    const token = signGuestSession(existingUserId, SECRET)
    const { context, request, setCookie } = makeContext({ [GUEST_SESSION_COOKIE]: token })

    await expect(guard.canActivate(context)).resolves.toBe(true)
    expect(request[USER_ID_REQUEST_KEY]).toBe(existingUserId)
    // #318 — a verified guest cookie is still 'guest', never 'session'.
    expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('guest')
    expect(setCookie).not.toHaveBeenCalled()
    // I/O-free guest path (ADR-0012 §2): no better-auth session cookie means no DB read.
    expect(getSession).not.toHaveBeenCalled()
  })

  it('mints a fresh userId and sets a cookie when no cookie is present, without touching better-auth', async () => {
    const getSession = vi.fn()
    const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
    const { context, request, setCookie } = makeContext({})

    await expect(guard.canActivate(context)).resolves.toBe(true)
    const userId = request[USER_ID_REQUEST_KEY]
    expect(typeof userId).toBe('string')
    expect((userId as string).length).toBeGreaterThan(0)
    expect(setCookie).toHaveBeenCalledOnce()
    const [cookieName, cookieValue, options] = setCookie.mock.calls[0] as [
      string,
      string,
      Record<string, unknown>,
    ]
    expect(cookieName).toBe(GUEST_SESSION_COOKIE)
    expect(cookieValue.startsWith(`${userId as string}.`)).toBe(true)
    expect(options.httpOnly).toBe(true)
    expect(options.sameSite).toBe('none')
    expect(options.secure).toBe(true)
    expect(getSession).not.toHaveBeenCalled()
    // #318 — a freshly-minted guest is 'guest', never 'session'.
    expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('guest')
  })

  it('mints a fresh userId when the guest cookie is tampered/forged (never trusts it)', async () => {
    const getSession = vi.fn()
    const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
    const { context, request, setCookie } = makeContext({
      [GUEST_SESSION_COOKIE]: 'attacker-supplied-user-id.deadbeef',
    })

    await expect(guard.canActivate(context)).resolves.toBe(true)
    expect(request[USER_ID_REQUEST_KEY]).not.toBe('attacker-supplied-user-id')
    expect(setCookie).toHaveBeenCalledOnce()
  })

  // CodeQL #146: the guest cookie is client-controlled; whether it is present must never decide
  // whose identity the request gets. Only a cookie signed by the server names an existing guest.
  it('never adopts a guest id the client chose, whatever shape the guest cookie has', async () => {
    const victim = 'victim-guest-id'
    const unsigned: unknown[] = [
      undefined,
      '',
      victim,
      `${victim}.`,
      `.${signGuestSession(victim, SECRET).split('.')[1]}`,
      signGuestSession(victim, 'another-secret'),
      [signGuestSession(victim, 'another-secret')],
      { toString: () => victim },
    ]
    for (const cookie of unsigned) {
      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), fakeTokens())
      const { context, request, setCookie } = makeContext({ [GUEST_SESSION_COOKIE]: cookie as string | undefined })

      await expect(guard.canActivate(context)).resolves.toBe(true)
      const userId = request[USER_ID_REQUEST_KEY]
      expect(userId).not.toBe(victim)
      expect(userId).toMatch(/^[0-9a-f-]{36}$/)
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('guest')
      // The fresh id comes with a cookie the server signed for exactly that id.
      expect(setCookie).toHaveBeenCalledOnce()
      expect(setCookie.mock.calls[0]![1]).toBe(signGuestSession(userId as string, SECRET))
    }
  })

  it('two requests with no cookie get two different userIds (no cross-request leakage)', async () => {
    const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), fakeTokens())
    const first = makeContext({})
    const second = makeContext({})

    await guard.canActivate(first.context)
    await guard.canActivate(second.context)

    expect(first.request[USER_ID_REQUEST_KEY]).not.toBe(second.request[USER_ID_REQUEST_KEY])
  })

  // --- ADR-0012 §2: a verified better-auth session wins over a guest cookie ---
  describe('a better-auth session cookie is present', () => {
    it('a verified session wins: userId = session.user.id, and no guest cookie is minted or touched', async () => {
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'real-account-id', twoFactorEnabled: true }, session: {} })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      // Even carrying a guest cookie too (e.g. a browser that never cleared it) — the
      // verified session must still win per ADR-0012 §2's precedence rule.
      const guestToken = signGuestSession('some-guest', SECRET)
      const { context, request, setCookie } = makeContext({
        [SESSION_COOKIE_NAME]: 'a-better-auth-session-cookie-value',
        [GUEST_SESSION_COOKIE]: guestToken,
      })

      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('real-account-id')
      // #318 — the signal @RequiresAccount() reads: a verified session is 'session'.
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('session')
      expect(setCookie).not.toHaveBeenCalled()
      expect(getSession).toHaveBeenCalledOnce()
    })

    it('WEB-24: an expired/revoked session is refused with 401 SESSION_EXPIRED and its cookie cleared, never turned into a guest', async () => {
      const getSession = vi.fn().mockResolvedValue(null)
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request, setCookie, clearCookie } = makeContext({
        [SESSION_COOKIE_NAME]: 'a-revoked-session-cookie-value',
      })

      await expect(guard.canActivate(context)).rejects.toMatchObject({ code: 'SESSION_EXPIRED', kind: 'unauthenticated' })
      // A signed-in user's save must not silently land in a freshly minted guest account.
      expect(setCookie).not.toHaveBeenCalled()
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBeUndefined()
      expect(clearCookie).toHaveBeenCalledWith(SESSION_COOKIE_NAME, expect.objectContaining({ path: '/', secure: true }))
    })
  })

  // --- ADR-0122 rule 4: the native app's session token as a bearer; the same session as the cookie ---
  describe('a session token as a bearer (the native app, ADR-0122)', () => {
    const SIGNED = 'rawsessiontoken123.c2lnbmF0dXJl'

    it('is the same kind of session as the cookie: userId, kind "session", verified flag, no guest cookie', async () => {
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'native-user', emailVerified: true, twoFactorEnabled: true }, session: {} })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request, setCookie } = makeContext({}, { authorization: `Bearer ${SIGNED}` }, OrdinaryController)

      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('native-user')
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('session')
      expect(request[AUTH_CONTEXT_REQUEST_KEY]).toEqual({ source: 'nutzer' })
      expect(request[EMAIL_VERIFIED_REQUEST_KEY]).toBe(true)
      expect(setCookie).not.toHaveBeenCalled()
      // The session lookup gets the Authorization header: better-auth's bearer plugin turns it into the session cookie.
      expect(getSession.mock.calls[0]![0].headers.get('authorization')).toBe(`Bearer ${SIGNED}`)
    })

    it('a revoked or expired session token is a 401 SESSION_EXPIRED on the next use, never a guest', async () => {
      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn().mockResolvedValue(null)), fakeTokens())
      const { context, request, setCookie } = makeContext({}, { authorization: `Bearer ${SIGNED}` }, OrdinaryController)
      await expect(guard.canActivate(context)).rejects.toMatchObject({ code: 'SESSION_EXPIRED', kind: 'unauthenticated' })
      expect(setCookie).not.toHaveBeenCalled()
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
    })

    it('a session past the absolute cap is refused like an expired one', async () => {
      const createdAt = new Date(Date.now() - SESSION_ABSOLUTE_MAX_AGE_MS - 60_000)
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'native-user', twoFactorEnabled: true }, session: { createdAt } })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context } = makeContext({}, { authorization: `Bearer ${SIGNED}` }, OrdinaryController)
      await expect(guard.canActivate(context)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
    })

    it('still asks for the second factor like the cookie session does', async () => {
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'native-user', twoFactorEnabled: false }, session: {} })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession, { twoFactorEnabled: false }), fakeTokens())
      const { context } = makeContext({}, { authorization: `Bearer ${SIGNED}` }, OrdinaryController)
      await expect(guard.canActivate(context)).rejects.toMatchObject({ code: SECOND_FACTOR_SETUP_REQUIRED_CODE })
    })

    it('the assistant tokens keep their narrow meaning: an OAuth token (opaque or JWT) on an ordinary controller is still refused with 403', async () => {
      const getSession = vi.fn()
      const findOpaqueToken = vi.fn()
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens({ findOpaqueToken }))
      for (const token of ['some-opaque-oauth-token', 'header.payload.signature']) {
        const { context } = makeContext({}, { authorization: `Bearer ${token}` }, OrdinaryController)
        await expect(guard.canActivate(context)).rejects.toMatchObject({ code: 'ASSISTANT_TOKEN_MCP_ONLY' })
      }
      expect(getSession).not.toHaveBeenCalled()
      expect(findOpaqueToken).not.toHaveBeenCalled()
    })

    it('a session token is no assistant token: the MCP endpoint does not take it', async () => {
      const getSession = vi.fn()
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context } = makeContext({}, { authorization: `Bearer ${SIGNED}` }, McpLikeController)
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthenticatedError)
      expect(getSession).not.toHaveBeenCalled()
    })
  })

  // --- A public route (H2-17): never a guest; the signed-in user when a valid session comes with it ---
  describe('a public route', () => {
    const publicHandler = () => undefined
    Reflect.defineMetadata(PUBLIC_ROUTE, true, publicHandler)
    const publicContext = (cookies: Record<string, string | undefined>) => {
      const made = makeContext(cookies)
      const context = { ...(made.context as object), getHandler: () => publicHandler } as unknown as ExecutionContext
      return { ...made, context }
    }

    it('with a valid session runs as that user, and mints no guest cookie', async () => {
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'owner-id', emailVerified: true, twoFactorEnabled: true }, session: {} })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request, setCookie } = publicContext({ [SESSION_COOKIE_NAME]: 'sess' })
      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('owner-id')
      expect(setCookie).not.toHaveBeenCalled()
    })

    it('without a session stays without a user: no guest, no cookie, no session lookup', async () => {
      const getSession = vi.fn()
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request, setCookie } = publicContext({})
      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
      expect(setCookie).not.toHaveBeenCalled()
      expect(getSession).not.toHaveBeenCalled()
    })

    it('an expired session is ignored, not answered with 401: the route is public', async () => {
      const getSession = vi.fn().mockResolvedValue(null)
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request, clearCookie } = publicContext({ [SESSION_COOKIE_NAME]: 'expired' })
      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
      expect(clearCookie).not.toHaveBeenCalled()
    })
  })

  // --- ADR-0103 §2: an absolute cap on session age (freshAge stays 0, ADR-0027) ---
  describe('absolute session cap', () => {
    it('refuses a session older than the absolute cap with 401 SESSION_EXPIRED (never left as "session")', async () => {
      const createdAt = new Date(Date.now() - (SESSION_ABSOLUTE_MAX_AGE_MS + 60_000))
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'real-account-id', emailVerified: true, twoFactorEnabled: true }, session: { createdAt } })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request } = makeContext({ [SESSION_COOKIE_NAME]: 'an-indefinitely-renewed-cookie' })

      await expect(guard.canActivate(context)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' })
      // An over-cap session must never leave the request as 'session' — that would admit a stolen,
      // forever-renewed cookie past @RequiresAccount().
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBeUndefined()
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
    })

    it('accepts a session created within the cap and stashes emailVerified', async () => {
      const createdAt = new Date(Date.now() - 60_000)
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'real-account-id', emailVerified: true, twoFactorEnabled: true }, session: { createdAt } })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request } = makeContext({ [SESSION_COOKIE_NAME]: 'a-fresh-cookie' })

      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('session')
      expect(request[EMAIL_VERIFIED_REQUEST_KEY]).toBe(true)
    })

    it('stashes emailVerified = false for a signed-in but unverified account', async () => {
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'u1', emailVerified: false, twoFactorEnabled: true }, session: { createdAt: new Date() } })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())
      const { context, request } = makeContext({ [SESSION_COOKIE_NAME]: 'fresh' })

      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('session')
      expect(request[EMAIL_VERIFIED_REQUEST_KEY]).toBe(false)
    })
  })

  // --- ADR-0052 §2/§4/§10: OAuth 2.1 Bearer Token for Assistants ---
  describe('OAuth 2.1 Bearer Token', () => {
    function hashToken(raw: string): string {
      return createHash('sha256').update(raw).digest('base64url')
    }

    it('refuses an assistant token on every controller but the MCP endpoint, before looking it up', async () => {
      const findUnique = vi.fn()
      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), fakeTokens({ findOpaqueToken: findUnique }))
      const { context, request } = makeContext({}, { authorization: 'Bearer some-valid-token' }, OrdinaryController)
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenError)
      expect(findUnique).not.toHaveBeenCalled()
      expect(request[USER_ID_REQUEST_KEY]).toBeUndefined()
    })

    it('a valid bearer token sets userId, userIdKind = bearer, and authContext with assistant info', async () => {
      const rawToken = 'test-access-token-123'
      const hashed = hashToken(rawToken)
      const tokenRecord = {
        userId: 'oauth-user-id',
        clientId: 'client-1',
        scopes: ['openid', 'steuerdaten:read', 'steuerdaten:write'],
        expiresAt: new Date(Date.now() + 60_000),
        revoked: null,
        client: { clientId: 'client-1', name: 'Claude Assistant', disabled: false },
      }
      const tokens = fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(tokenRecord), hasConsent: vi.fn().mockResolvedValue(true) })

      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), tokens)
      const { context, request, setCookie } = makeContext({}, { authorization: `Bearer ${rawToken}` })

      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('oauth-user-id')
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('bearer')
      expect(request[AUTH_CONTEXT_REQUEST_KEY]).toEqual({
        source: 'assistent',
        clientId: 'client-1',
        clientName: 'Claude Assistant',
        scopes: ['openid', 'steuerdaten:read', 'steuerdaten:write'],
      })
      expect(setCookie).not.toHaveBeenCalled()
      expect(tokens.findOpaqueToken).toHaveBeenCalledWith(hashed)
    })

    it('an opaque token whose consent was deleted is refused at once, like a JWT (ADR-0052 §10)', async () => {
      const tokenRecord = {
        userId: 'oauth-user-id',
        clientId: 'client-1',
        scopes: ['openid'],
        expiresAt: new Date(Date.now() + 60_000),
        revoked: null,
        client: { clientId: 'client-1', name: 'Claude', disabled: false },
      }
      const tokens = fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(tokenRecord), hasConsent: vi.fn().mockResolvedValue(false) })
      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), tokens)
      const { context } = makeContext({}, { authorization: 'Bearer opaque-without-consent' })
      await expect(guard.canActivate(context)).rejects.toThrow(UnauthenticatedError)
      expect(tokens.hasConsent).toHaveBeenCalledWith('oauth-user-id', 'client-1')
    })

    it('an expired bearer token throws UnauthenticatedError (never falls back to guest)', async () => {
      const rawToken = 'expired-token'
      const tokenRecord = {
        userId: 'oauth-user-id',
        clientId: 'client-1',
        scopes: ['openid'],
        expiresAt: new Date(Date.now() - 1000), // expired
        revoked: null,
        client: { clientId: 'client-1', name: 'Claude', disabled: false },
      }
      const tokens = fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(tokenRecord) })

      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), tokens)
      const { context, setCookie } = makeContext({}, { authorization: `Bearer ${rawToken}` })

      await expect(guard.canActivate(context)).rejects.toThrow(UnauthenticatedError)
      expect(setCookie).not.toHaveBeenCalled()
    })

    it('a revoked bearer token throws UnauthenticatedError', async () => {
      const rawToken = 'revoked-token'
      const tokenRecord = {
        userId: 'oauth-user-id',
        clientId: 'client-1',
        scopes: ['openid'],
        expiresAt: new Date(Date.now() + 60_000),
        revoked: new Date(), // revoked
        client: { clientId: 'client-1', name: 'Claude', disabled: false },
      }
      const tokens = fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(tokenRecord) })

      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), tokens)
      const { context, setCookie } = makeContext({}, { authorization: `Bearer ${rawToken}` })

      await expect(guard.canActivate(context)).rejects.toThrow(UnauthenticatedError)
      expect(setCookie).not.toHaveBeenCalled()
    })

    it('an unknown bearer token throws UnauthenticatedError', async () => {
      const tokens = fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(null) })

      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), tokens)
      const { context, setCookie } = makeContext({}, { authorization: 'Bearer nonexistent-token' })

      await expect(guard.canActivate(context)).rejects.toThrow(UnauthenticatedError)
      expect(setCookie).not.toHaveBeenCalled()
    })

    it('a disabled client token throws UnauthenticatedError', async () => {
      const rawToken = 'token-for-disabled-client'
      const tokenRecord = {
        userId: 'oauth-user-id',
        clientId: 'client-1',
        scopes: ['openid'],
        expiresAt: new Date(Date.now() + 60_000),
        revoked: null,
        client: { clientId: 'client-1', name: 'Claude', disabled: true }, // disabled client
      }
      const tokens = fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(tokenRecord) })

      const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn()), tokens)
      const { context, setCookie } = makeContext({}, { authorization: `Bearer ${rawToken}` })

      await expect(guard.canActivate(context)).rejects.toThrow(UnauthenticatedError)
      expect(setCookie).not.toHaveBeenCalled()
    })

    it('sets authContext = { source: "nutzer" } for normal session and guest', async () => {
      const getSession = vi.fn().mockResolvedValue({ user: { id: 'u1', twoFactorEnabled: true }, session: {} })
      const guard = new UserContextGuard(makeBetterAuthBundle(getSession), fakeTokens())

      const sessionReq = makeContext({ [SESSION_COOKIE_NAME]: 'sess' })
      await guard.canActivate(sessionReq.context)
      expect(sessionReq.request[AUTH_CONTEXT_REQUEST_KEY]).toEqual({ source: 'nutzer' })

      const guestReq = makeContext({})
      await guard.canActivate(guestReq.context)
      expect(guestReq.request[AUTH_CONTEXT_REQUEST_KEY]).toEqual({ source: 'nutzer' })
    })
  })

  // MCP clients ask for a token bound to the MCP endpoint (RFC 8707): better-auth signs it as a JWT.
  describe('OAuth 2.1 JWT access token for the MCP endpoint (ADR-0052 §2)', () => {
    const BASE = 'http://localhost:3501'
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'EdDSA' }
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    function jwt(claims: Record<string, unknown>): string {
      const head = `${b64({ alg: 'EdDSA', kid: 'k1', typ: 'at+jwt' })}.${b64(claims)}`
      return `${head}.${signWith(null, Buffer.from(head), privateKey).toString('base64url')}`
    }
    const now = Math.floor(Date.now() / 1000)
    const valid = { iss: `${BASE}/api/auth`, aud: `${BASE}/mcp/sse`, sub: 'oauth-user-id', client_id: 'client-1', azp: 'client-1', scope: 'steuerdaten:read steuerdaten:write', iat: now, exp: now + 600 }

    function bundle(): BetterAuthBundle {
      return {
        auth: { api: { getSession: vi.fn(), getJwks: vi.fn().mockResolvedValue({ keys: [jwk] }) }, $context: Promise.resolve({ internalAdapter: { findUserById: async () => ({ twoFactorEnabled: true }), findAccounts: async () => [] } }), options: { baseURL: BASE } } as unknown as BetterAuthBundle['auth'],
        sessionCookieName: SESSION_COOKIE_NAME,
        enabledSocialProviders: [],
        rateLimitStorage: createResettableRateLimitStorage(),
      }
    }
    function tokensFor(client: AssistantClient | null = { name: 'Claude', disabled: false }, consented = true) {
      return fakeTokens({ findClient: vi.fn().mockResolvedValue(client), hasConsent: vi.fn().mockResolvedValue(consented) })
    }

    it('a JWT for the MCP endpoint sets the assistant context from its claims and the client', async () => {
      const guard = new UserContextGuard(bundle(), tokensFor())
      const { context, request } = makeContext({}, { authorization: `Bearer ${jwt(valid)}` })
      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('oauth-user-id')
      expect(request[USER_ID_KIND_REQUEST_KEY]).toBe('bearer')
      expect(request[AUTH_CONTEXT_REQUEST_KEY]).toEqual({ source: 'assistent', clientId: 'client-1', clientName: 'Claude', scopes: ['steuerdaten:read', 'steuerdaten:write'] })
    })

    it('accepts a JWT for the Streamable HTTP endpoint /mcp as well as one for /mcp/sse (ADR-0052 amendment 6)', async () => {
      const guard = new UserContextGuard(bundle(), tokensFor())
      const { context, request } = makeContext({}, { authorization: `Bearer ${jwt({ ...valid, aud: `${BASE}/mcp` })}` })
      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('oauth-user-id')
    })

    it('refuses a JWT for another audience, another issuer or a forged signature', async () => {
      for (const token of [jwt({ ...valid, aud: 'https://elsewhere.example/api' }), jwt({ ...valid, iss: 'https://evil.example' }), `${jwt(valid).slice(0, -4)}AAAA`]) {
        const guard = new UserContextGuard(bundle(), tokensFor())
        const { context } = makeContext({}, { authorization: `Bearer ${token}` })
        await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthenticatedError)
      }
    })

    it('a revoked connection stops a JWT at once: no consent, no access (ADR-0052 §10)', async () => {
      const guard = new UserContextGuard(bundle(), tokensFor(undefined, false))
      const { context } = makeContext({}, { authorization: `Bearer ${jwt(valid)}` })
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthenticatedError)
    })

    it('refuses a JWT of a disabled client and one without a user (client credentials)', async () => {
      const disabled = new UserContextGuard(bundle(), tokensFor({ name: 'Claude', disabled: true }))
      await expect(disabled.canActivate(makeContext({}, { authorization: `Bearer ${jwt(valid)}` }).context)).rejects.toBeInstanceOf(UnauthenticatedError)
      const machine = new UserContextGuard(bundle(), tokensFor())
      await expect(machine.canActivate(makeContext({}, { authorization: `Bearer ${jwt({ ...valid, sub: 'client-1' })}` }).context)).rejects.toBeInstanceOf(UnauthenticatedError)
    })
  })
})

describe('UserContextGuard — new guests per address (API-9)', () => {
  beforeEach(() => {
    process.env.GUEST_SESSION_SECRET = SECRET
    process.env.NODE_ENV = 'test'
  })

  it('lets one address start at most 20 guests with data an hour; a known guest keeps writing', async () => {
    const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn().mockResolvedValue(null)), fakeTokens())
    const write = (cookies: Record<string, string | undefined>) => {
      const { context, request } = makeContext(cookies, {}, OrdinaryController)
      request.method = 'PUT'
      request.ip = '198.51.100.9'
      return guard.canActivate(context)
    }
    for (let i = 0; i < 20; i++) await expect(write({})).resolves.toBe(true)
    await expect(write({})).rejects.toThrow('Zu viele Änderungen ohne Konto')
    await expect(write({ [GUEST_SESSION_COOKIE]: signGuestSession('known-guest', SECRET) })).resolves.toBe(true)
  })

  // REQ-007 / ADR-0117: a second factor is mandatory for an account that signs in with a password.
  describe('the second factor is mandatory', () => {
    const sessionCookies = { [SESSION_COOKIE_NAME]: 'sess' }
    const accountWithout = (twoFactorEnabled?: boolean) => vi.fn().mockResolvedValue({ user: { id: 'acc-1', emailVerified: true, ...(twoFactorEnabled === undefined ? {} : { twoFactorEnabled }) }, session: { createdAt: new Date() } })

    function contextFor(handler: (() => void) | undefined, cookies: Record<string, string | undefined>) {
      const made = makeContext(cookies)
      const ctx = made.context as unknown as { getHandler?: () => unknown }
      if (handler) ctx.getHandler = () => handler
      return made
    }

    it('refuses a password account without the factor with SECOND_FACTOR_SETUP_REQUIRED', async () => {
      const guard = new UserContextGuard(makeBetterAuthBundle(accountWithout(false), { providers: ['credential'] }), fakeTokens())
      const { context } = contextFor(() => undefined, sessionCookies)
      await expect(guard.canActivate(context)).rejects.toMatchObject({ code: SECOND_FACTOR_SETUP_REQUIRED_CODE })
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenError)
    })

    it('treats a session whose user carries no flag as without the factor (fail closed)', async () => {
      const guard = new UserContextGuard(makeBetterAuthBundle(accountWithout(undefined), { providers: ['credential'] }), fakeTokens())
      await expect(guard.canActivate(contextFor(() => undefined, sessionCookies).context)).rejects.toMatchObject({ code: SECOND_FACTOR_SETUP_REQUIRED_CODE })
    })

    it('lets the same account through on a route that allows it (the status the setup reads, account deletion)', async () => {
      const guard = new UserContextGuard(makeBetterAuthBundle(accountWithout(false), { providers: ['credential'] }), fakeTokens())
      const handler = () => undefined
      Reflect.defineMetadata(ALLOW_WITHOUT_SECOND_FACTOR, true, handler)
      const { context, request } = contextFor(handler, sessionCookies)
      await expect(guard.canActivate(context)).resolves.toBe(true)
      expect(request[USER_ID_REQUEST_KEY]).toBe('acc-1')
    })

    it('lets an account with the factor through without any further lookup', async () => {
      const bundle = makeBetterAuthBundle(accountWithout(true), { providers: ['credential'] })
      const guard = new UserContextGuard(bundle, fakeTokens())
      await expect(guard.canActivate(contextFor(() => undefined, sessionCookies).context)).resolves.toBe(true)
      const { internalAdapter } = await (bundle.auth as unknown as { $context: Promise<{ internalAdapter: { findAccounts: Mock } }> }).$context
      expect(internalAdapter.findAccounts).not.toHaveBeenCalled()
    })

    it('exempts an account that only signs in through a provider (no password, no enrolment possible)', async () => {
      const guard = new UserContextGuard(makeBetterAuthBundle(accountWithout(false), { providers: ['google'] }), fakeTokens())
      await expect(guard.canActivate(contextFor(() => undefined, sessionCookies).context)).resolves.toBe(true)
    })

    it('does not exempt an account that has a password besides a provider', async () => {
      const guard = new UserContextGuard(makeBetterAuthBundle(accountWithout(false), { providers: ['google', 'credential'] }), fakeTokens())
      await expect(guard.canActivate(contextFor(() => undefined, sessionCookies).context)).rejects.toMatchObject({ code: SECOND_FACTOR_SETUP_REQUIRED_CODE })
    })

    it('never asks a guest for a second factor, and reads no account for it', async () => {
      const bundle = makeBetterAuthBundle(vi.fn(), { providers: ['credential'] })
      const guard = new UserContextGuard(bundle, fakeTokens())
      await expect(guard.canActivate(contextFor(() => undefined, {}).context)).resolves.toBe(true)
      const { internalAdapter } = await (bundle.auth as unknown as { $context: Promise<{ internalAdapter: { findAccounts: Mock; findUserById: Mock } }> }).$context
      expect(internalAdapter.findAccounts).not.toHaveBeenCalled()
      expect(internalAdapter.findUserById).not.toHaveBeenCalled()
    })

    describe('an assistant token', () => {
      const tokenRecord = {
        userId: 'oauth-user-id',
        clientId: 'client-1',
        scopes: ['steuerdaten:read'],
        expiresAt: new Date(Date.now() + 60_000),
        revoked: null,
        client: { clientId: 'client-1', name: 'Claude Assistant', disabled: false },
      }
      const tokens = () => fakeTokens({ findOpaqueToken: vi.fn().mockResolvedValue(tokenRecord), hasConsent: vi.fn().mockResolvedValue(true) })

      it('of an account without the factor is refused', async () => {
        const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn(), { providers: ['credential'], twoFactorEnabled: false }), tokens())
        const { context } = makeContext({}, { authorization: 'Bearer raw-token' })
        await expect(guard.canActivate(context)).rejects.toMatchObject({ code: SECOND_FACTOR_SETUP_REQUIRED_CODE })
      })

      it('of an account with the factor passes', async () => {
        const guard = new UserContextGuard(makeBetterAuthBundle(vi.fn(), { providers: ['credential'], twoFactorEnabled: true }), tokens())
        const { context } = makeContext({}, { authorization: 'Bearer raw-token' })
        await expect(guard.canActivate(context)).resolves.toBe(true)
      })
    })
  })
})
