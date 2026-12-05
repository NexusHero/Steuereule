import { createHmac, timingSafeEqual } from 'node:crypto'
import { APP_PLATFORM_HEADER } from '@steuereule/core'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { bearerTokenOf, isSessionBearerToken } from './session-bearer.js'

const SESSION_TOKEN_RESPONSE_HEADER = 'set-auth-token'

/**
 * Is `token` (`value.signature`) signed with `secret`? The signature is the HMAC-SHA256 of the value, in base64 as
 * better-call signs cookies (base64url accepted too, as the bearer plugin does).
 */
export function isSignedSessionToken(token: string, secret: string): boolean {
  const [value, signature] = token.split('.')
  if (!value || !signature) return false
  const digest = createHmac('sha256', secret).update(value).digest()
  // Compared as text, not decoded: a decoder skips what follows the padding, so `sig=x` would pass for `sig=`.
  const given = Buffer.from(signature)
  return [digest.toString('base64'), digest.toString('base64').replaceAll('=', ''), digest.toString('base64url')].some((form) => {
    const expected = Buffer.from(form)
    return expected.length === given.length && timingSafeEqual(expected, given)
  })
}

/**
 * Who reads a session token from a header: the native app, which sends its platform and no Origin. A browser sends
 * Origin on every cross-origin request and on every POST, so a page's script that names a platform is still not the
 * app. The one browser request without Origin is a same-origin GET: if it carries the session cookie, it is the
 * browser's own session being refreshed, and the token is not handed to it either.
 */
export function isNativeClient(headers: Headers | undefined, method: string | undefined, sessionCookieName: string): boolean {
  if (!headers) return false
  if (!headers.get(APP_PLATFORM_HEADER)) return false
  if (headers.get('origin')) return false
  if ((method ?? 'GET').toUpperCase() !== 'GET') return true
  const cookie = headers.get('cookie') ?? ''
  return !cookie.split(';').some((pair) => pair.trim().startsWith(`${sessionCookieName}=`))
}

/**
 * The app's requests, as they came in. Their Origin is set by {@link sessionTokenScopePlugin}'s `onRequest`, so the
 * hooks cannot tell them by a missing Origin any more; they find the request here.
 */
const nativeRequests = new WeakSet<Request>()

/**
 * Could a browser have sent this request? A browser sends `Origin` on every POST and every cross-origin request, and
 * Fetch Metadata (`Sec-Fetch-Site`) on every request to a secure origin. The app sends neither, and its platform.
 */
function isAppRequest(request: Request, sessionCookieName: string): boolean {
  return !request.headers.has('sec-fetch-site') && isNativeClient(request.headers, request.method, sessionCookieName)
}

/**
 * Keeps each client to its own form of the session (ADR-0122 rule 4, #669 review):
 * - The signed token in `set-auth-token` goes to the native app only. The bearer plugin adds it to every response that
 *   sets the session cookie, also to the web's sign-ins, where a script injected into the page could read it and get
 *   around the cookie's HttpOnly.
 * - The session cookie goes to the browser only. The native app keeps its token in SecureStore; a cookie of the same
 *   session in the OS cookie store (on disk, in backups) would outlive the sign-out, which clears the token only.
 * - A bearer that is not signed by the server is refused. The bearer plugin ignores it and better-auth then reads the
 *   cookie the request also carries, while the CSRF guard let the request through for its Authorization header.
 *
 * Listed after the bearer plugin, so its after hook sees the header that plugin set.
 */
export const sessionTokenScopePlugin: BetterAuthPlugin = {
  id: 'session-token-scope',
  /**
   * better-auth refuses a request that carries a cookie and no Origin (CSRF). The app has no origin, and the OS cookie
   * jar does send cookies before it holds a token: the guest cookie, and the `two_factor` cookie of a sign-in that
   * waits for its code. A request no browser could have sent is no cross-site request, so it gets the API's own
   * origin, the way better-auth's Expo plugin sets the app's. A browser's request is left as it came.
   */
  onRequest: async (request, ctx) => {
    if (!isAppRequest(request, ctx.authCookies.sessionToken.name)) return
    const headers = new Headers(request.headers)
    headers.set('origin', new URL(ctx.baseURL).origin)
    const marked = new Request(request, { headers })
    nativeRequests.add(marked)
    return { request: marked }
  },
  hooks: {
    before: [
      {
        matcher: (context) => Boolean(context.request?.headers.get('authorization') ?? context.headers?.get('authorization')),
        handler: createAuthMiddleware(async (ctx) => {
          const bearer = bearerTokenOf(ctx.request?.headers.get('authorization') ?? ctx.headers?.get('authorization') ?? undefined)
          if (bearer === undefined || !isSessionBearerToken(bearer)) return
          let decoded = bearer
          try {
            decoded = decodeURIComponent(bearer)
          } catch {
            // Not percent-encoded after all: checked as it came.
          }
          if (!isSignedSessionToken(decoded, ctx.context.secret)) {
            throw new APIError('UNAUTHORIZED', { code: 'SESSION_TOKEN_INVALID', message: 'Die Sitzung ist nicht gültig. Melde dich neu an.' })
          }
        }),
      },
    ],
    after: [
      {
        matcher: () => true,
        handler: createAuthMiddleware(async (ctx) => {
          const headers = ctx.context.responseHeaders
          if (!headers) return
          const { sessionToken, sessionData, dontRememberToken } = ctx.context.authCookies
          // The request as the client sent it: the bearer plugin writes the token into the cookie of ctx.headers.
          const native = ctx.request !== undefined ? nativeRequests.has(ctx.request) : isNativeClient(ctx.headers, ctx.method, sessionToken.name)
          if (native) {
            const lines = headers.getSetCookie()
            const session = new Set([sessionToken.name, sessionData.name, dontRememberToken.name])
            if (lines.some((line) => session.has(line.slice(0, line.indexOf('=')).trim()))) {
              headers.delete('set-cookie')
              for (const line of lines) if (!session.has(line.slice(0, line.indexOf('=')).trim())) headers.append('set-cookie', line)
            }
            return
          }
          if (!headers.has(SESSION_TOKEN_RESPONSE_HEADER)) return
          headers.delete(SESSION_TOKEN_RESPONSE_HEADER)
          const exposed = (headers.get('access-control-expose-headers') ?? '')
            .split(',')
            .map((name) => name.trim())
            .filter((name) => name !== '' && name.toLowerCase() !== SESSION_TOKEN_RESPONSE_HEADER)
          if (exposed.length === 0) headers.delete('access-control-expose-headers')
          else headers.set('access-control-expose-headers', exposed.join(', '))
        }),
      },
    ],
  },
}
