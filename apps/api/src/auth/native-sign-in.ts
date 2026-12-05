import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import type { BetterAuthPlugin } from 'better-auth'
import { addOAuthServerContext, APIError, createAuthEndpoint, createAuthMiddleware, getOAuthState } from 'better-auth/api'
import { parseSetCookieHeader } from 'better-auth/cookies'
import * as z from 'zod'

/**
 * The social sign-in of the native app (ADR-0122 amendment, #669 review): the app starts it, the system browser runs
 * it, and the app ends it by trading a one-time code for its session token. Three things make that safe:
 *
 * 1. **PKCE.** The app makes a random verifier and sends its SHA-256 (`challenge`) when it asks for the provider's
 *    address. The challenge rides in better-auth's own OAuth state (server context), so nothing the browser or the
 *    provider sends can change it. The callback hands out a code, never the token, and the code opens the session only
 *    together with the verifier, which never left the app. An app that caught the redirect would hold a code it cannot
 *    use.
 * 2. **The state cookie in the right browser.** better-auth binds a sign-in to the browser that started it with a
 *    signed `state` cookie. The app asks for the address with its own `fetch`, so that cookie would land in the app's
 *    cookie jar, not in the system browser that comes back to the callback, and every app sign-in would fail. The
 *    cookie is held back here and handed to the system browser by `/native/sign-in/start`, the first address it opens.
 * 3. **No session in the browser.** The callback's session cookie is taken out of the browser's response: the session
 *    belongs to the app, and the browser keeps nothing it could be used with later.
 *
 * The redirect goes to the web app's `/app/auth-callback`, a verified link of the app (Universal Link on iOS 17.4+,
 * App Link on Android; the web host names the app under /.well-known). No other app can register for it, so an app
 * that starts a sign-in of its own with its own verifier never sees the code of the person who finished it
 * (RFC 8252 §8.1). A custom scheme (`steuereule://`) is not accepted as a target: any app can claim one.
 */

/** The header the app sends its PKCE challenge in when it asks for the provider's address. */
export const NATIVE_SIGN_IN_CHALLENGE_HEADER = 'x-native-sign-in-challenge'
/** The query parameter the callback's redirect to the app carries the one-time code in. */
export const NATIVE_SIGN_IN_CODE_PARAM = 'code'
/** The error the redirect carries when a sign-in to the app's link was not started by the app (no challenge). */
export const NATIVE_SIGN_IN_UNBOUND_ERROR = 'native_sign_in_unbound'

/** The path of the app's verified sign-in link on the web app's host; the app and the web server use the same. */
export const NATIVE_SIGN_IN_CALLBACK_PATH = '/app/auth-callback'

export const NATIVE_SIGN_IN_START_PATH = '/native/sign-in/start'
export const NATIVE_SIGN_IN_EXCHANGE_PATH = '/native/sign-in/exchange'

/** The response header the app reads its session token from; the same one the bearer plugin answers a sign-in with. */
const SESSION_TOKEN_RESPONSE_HEADER = 'set-auth-token'
/** S256 of a verifier, base64url without padding: always 43 characters (RFC 7636 §4.2). */
const CHALLENGE_SHAPE = /^[A-Za-z0-9_-]{43}$/
/** A verifier: 43 to 128 unreserved characters (RFC 7636 §4.1). */
const VERIFIER_SHAPE = /^[A-Za-z0-9._~-]{43,128}$/
/** The handle and the code: 32 random bytes, base64url. */
const RANDOM_SHAPE = /^[A-Za-z0-9_-]{43}$/
/** How long the browser has to open the start address once the app asked for it. */
const START_TTL_MS = 5 * 60 * 1000
/** How long the app has to trade the code once the browser handed it back. */
const CODE_TTL_MS = 2 * 60 * 1000

const START_PREFIX = 'native-sign-in-start:'
const CODE_PREFIX = 'native-sign-in-code:'
const SERVER_CONTEXT_KEY = 'nativeSignInChallenge'

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest()
const base64url = (bytes: Buffer): string => bytes.toString('base64url')
const randomToken = (): string => base64url(randomBytes(32))
/** The verification row of a handle or code is found by its hash: a database read alone gives neither. */
const identifierOf = (prefix: string, secret: string): string => `${prefix}${base64url(sha256(secret))}`

export function challengeOf(verifier: string): string {
  return base64url(sha256(verifier))
}

/** The app's sign-in link on the web app's host, as `origin + path`. */
export function nativeSignInCallback(webAppUrl: string): string {
  return `${new URL(webAppUrl).origin}${NATIVE_SIGN_IN_CALLBACK_PATH}`
}

/** Is `url` the app's sign-in link, with any query but nothing else (no other path, no fragment, no credentials)? */
function isNativeTargetOf(callback: string): (url: unknown) => boolean {
  return (url) => {
    if (typeof url !== 'string') return false
    try {
      const parsed = new URL(url)
      return parsed.username === '' && parsed.password === '' && parsed.hash === '' && `${parsed.origin}${parsed.pathname}` === callback
    } catch {
      return false
    }
  }
}

/**
 * The session token is kept for the code's two minutes encrypted under a key made from the code itself: the row
 * alone opens nothing, and the code is only in the redirect the app received.
 */
/** The GCM tag is 16 bytes; it is checked at that length, never at a shorter one the sealed value claims. */
const GCM_TAG_BYTES = 16

function keyOf(code: string): Buffer {
  return Buffer.from(hkdfSync('sha256', code, Buffer.alloc(0), 'steuereule native sign-in code', 32))
}

export function sealToken(code: string, token: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyOf(code), iv, { authTagLength: GCM_TAG_BYTES })
  const sealed = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), sealed].map(base64url).join('.')
}

export function openToken(code: string, sealed: string): string | null {
  const [iv, tag, body] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'))
  if (!iv || !tag || !body || tag.length !== GCM_TAG_BYTES) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyOf(code), iv, { authTagLength: GCM_TAG_BYTES })
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Every Set-Cookie line of a response, but the ones named. */
function withoutCookies(headers: Headers, names: ReadonlySet<string>): void {
  const lines = headers.getSetCookie()
  if (lines.length === 0) return
  headers.delete('set-cookie')
  for (const line of lines) {
    const name = line.slice(0, line.indexOf('=')).trim()
    if (!names.has(name)) headers.append('set-cookie', line)
  }
}

interface StartRecord {
  readonly providerUrl: string
  readonly stateCookie: string
}

interface CodeRecord {
  readonly challenge: string
  readonly sealedToken: string
}

export function nativeSignInPlugin(webAppUrl: string) {
  const isNativeTarget = isNativeTargetOf(nativeSignInCallback(webAppUrl))
  return {
    id: 'native-sign-in',
    endpoints: {
      nativeSignInStart: createAuthEndpoint(
        NATIVE_SIGN_IN_START_PATH,
        { method: 'GET', query: z.object({ handle: z.string().regex(RANDOM_SHAPE) }) },
        async (ctx) => {
          const identifier = identifierOf(START_PREFIX, ctx.query.handle)
          const row = await ctx.context.internalAdapter.findVerificationValue(identifier)
          // Single use: whoever opens the address first gets the state cookie, a second opening gets nothing.
          if (row) await ctx.context.internalAdapter.deleteVerificationByIdentifier(identifier)
          if (!row || new Date(row.expiresAt).getTime() < Date.now()) throw new APIError('BAD_REQUEST', { code: 'NATIVE_SIGN_IN_EXPIRED', message: 'Die Anmeldung ist abgelaufen. Starte sie in der App neu.' })
          const record = JSON.parse(row.value) as StartRecord
          ctx.setHeader('set-cookie', record.stateCookie)
          throw ctx.redirect(record.providerUrl)
        },
      ),
      nativeSignInExchange: createAuthEndpoint(
        NATIVE_SIGN_IN_EXCHANGE_PATH,
        { method: 'POST', body: z.object({ code: z.string().regex(RANDOM_SHAPE), verifier: z.string().regex(VERIFIER_SHAPE) }) },
        async (ctx) => {
          const identifier = identifierOf(CODE_PREFIX, ctx.body.code)
          const row = await ctx.context.internalAdapter.findVerificationValue(identifier)
          // Single use, also when the verifier is wrong: a code is good for one try.
          if (row) await ctx.context.internalAdapter.deleteVerificationByIdentifier(identifier)
          const refused = new APIError('UNAUTHORIZED', { code: 'NATIVE_SIGN_IN_CODE_INVALID', message: 'Die Anmeldung konnte nicht abgeschlossen werden. Starte sie in der App neu.' })
          if (!row || new Date(row.expiresAt).getTime() < Date.now()) throw refused
          const record = JSON.parse(row.value) as CodeRecord
          const expected = Buffer.from(record.challenge)
          const given = Buffer.from(challengeOf(ctx.body.verifier))
          if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw refused
          const token = openToken(ctx.body.code, record.sealedToken)
          if (token === null) throw refused
          ctx.setHeader(SESSION_TOKEN_RESPONSE_HEADER, token)
          return ctx.json({ status: true })
        },
      ),
    },
    hooks: {
      before: [
        {
          // The app asks for the provider's address: its challenge goes into better-auth's state, out of anyone's reach.
          matcher: (context) => context.path === '/sign-in/social' && isNativeTarget((context.body as { callbackURL?: unknown } | undefined)?.callbackURL),
          handler: createAuthMiddleware(async (ctx) => {
            const challenge = ctx.headers?.get(NATIVE_SIGN_IN_CHALLENGE_HEADER) ?? ''
            if (!CHALLENGE_SHAPE.test(challenge)) {
              throw new APIError('BAD_REQUEST', { code: 'NATIVE_SIGN_IN_CHALLENGE_REQUIRED', message: 'Die Anmeldung in der App braucht eine aktuelle App-Version.' })
            }
            const body = ctx.body as { errorCallbackURL?: unknown }
            if (body.errorCallbackURL !== undefined && !isNativeTarget(body.errorCallbackURL)) {
              throw new APIError('BAD_REQUEST', { code: 'NATIVE_SIGN_IN_ERROR_TARGET', message: 'Die Anmeldung in der App kehrt nur in die App zurück.' })
            }
            await addOAuthServerContext({ [SERVER_CONTEXT_KEY]: challenge })
          }),
        },
      ],
      after: [
        {
          // The state cookie goes to the system browser, not to the app's cookie jar: the app gets an address of ours
          // that hands the cookie over and goes on to the provider.
          matcher: (context) => context.path === '/sign-in/social' && isNativeTarget((context.body as { callbackURL?: unknown } | undefined)?.callbackURL),
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as { url?: unknown } | undefined
            const headers = ctx.context.responseHeaders
            if (typeof returned?.url !== 'string' || !headers) return
            const stateName = ctx.context.createAuthCookie('state').name
            const stateCookie = headers.getSetCookie().find((line) => line.startsWith(`${stateName}=`))
            if (!stateCookie) return
            withoutCookies(headers, new Set([stateName]))
            const handle = randomToken()
            const record: StartRecord = { providerUrl: returned.url, stateCookie }
            await ctx.context.internalAdapter.createVerificationValue({
              identifier: identifierOf(START_PREFIX, handle),
              value: JSON.stringify(record),
              expiresAt: new Date(Date.now() + START_TTL_MS),
            })
            const start = new URL(`${ctx.context.baseURL}${NATIVE_SIGN_IN_START_PATH}`)
            start.searchParams.set('handle', handle)
            return ctx.json({ url: start.toString(), redirect: false })
          }),
        },
        {
          // The provider came back to the browser: the app gets a one-time code, the browser keeps no session.
          matcher: (context) => context.path?.startsWith('/callback') === true || context.path?.startsWith('/oauth2/callback') === true,
          handler: createAuthMiddleware(async (ctx) => {
            const headers = ctx.context.responseHeaders
            const location = headers?.get('location')
            if (!headers || !isNativeTarget(location)) return
            const target = new URL(location as string)
            const { sessionToken, sessionData, dontRememberToken } = ctx.context.authCookies
            const sessionCookies = new Set([sessionToken.name, sessionData.name, dontRememberToken.name])
            const session = parseSetCookieHeader(headers.get('set-cookie') ?? '').get(sessionToken.name)
            withoutCookies(headers, sessionCookies)
            if (!session?.value || session['max-age'] === 0) return
            // parseSetCookieHeader hands the value back decoded: the signed token as the bearer plugin would.
            const token = session.value
            const challenge = (await getOAuthState())?.serverContext?.[SERVER_CONTEXT_KEY]
            if (typeof challenge !== 'string' || !CHALLENGE_SHAPE.test(challenge)) {
              // A sign-in to the app's link the app did not start: the session it made is ended, not handed out.
              await ctx.context.internalAdapter.deleteSession(token.split('.')[0] ?? '')
              target.search = ''
              target.searchParams.set('error', NATIVE_SIGN_IN_UNBOUND_ERROR)
              ctx.setHeader('location', target.toString())
              return
            }
            const code = randomToken()
            const record: CodeRecord = { challenge, sealedToken: sealToken(code, token) }
            await ctx.context.internalAdapter.createVerificationValue({
              identifier: identifierOf(CODE_PREFIX, code),
              value: JSON.stringify(record),
              expiresAt: new Date(Date.now() + CODE_TTL_MS),
            })
            target.searchParams.set(NATIVE_SIGN_IN_CODE_PARAM, code)
            ctx.setHeader('location', target.toString())
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
