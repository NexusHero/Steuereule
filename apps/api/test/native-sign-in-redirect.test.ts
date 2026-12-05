// ADR-0122: the social sign-in of the native app ends at better-auth's callback, which redirects to steuereule://.
// The after hook puts the signed session token on exactly that redirect, and on no other.
import { describe, expect, it } from 'vitest'
import { NATIVE_SIGN_IN_TOKEN_PARAM, nativeSignInRedirectPlugin } from '../src/auth/native-sign-in-redirect.js'

const hook = nativeSignInRedirectPlugin.hooks!.after![0]!
const SESSION_COOKIE = 'steuereule.session_token'

/** Runs the hook against a callback that answered with `location` and `setCookie`; returns the location it leaves. */
async function run({ path = '/callback/google', location, setCookie }: { path?: string; location?: string; setCookie?: string }): Promise<string | undefined> {
  const responseHeaders = new Headers()
  if (location !== undefined) responseHeaders.set('location', location)
  if (setCookie !== undefined) responseHeaders.set('set-cookie', setCookie)
  const out = (await hook.handler({
    path,
    context: { responseHeaders, authCookies: { sessionToken: { name: SESSION_COOKIE } } },
    returnHeaders: true,
  } as never)) as unknown as { headers: Headers } | undefined
  return out?.headers.get('location') ?? undefined
}

const SIGNED = 'abc123.c2lnbmF0dXJl%2B%2F%3D'
const cookie = (value = SIGNED, extra = '') => `${SESSION_COOKIE}=${value}; Max-Age=604800; Path=/; HttpOnly${extra}`

describe('native sign-in redirect', () => {
  it('matches the callbacks of the providers and nothing else', () => {
    expect(hook.matcher({ path: '/callback/apple' } as never)).toBe(true)
    expect(hook.matcher({ path: '/callback/google' } as never)).toBe(true)
    expect(hook.matcher({ path: '/sign-in/email' } as never)).toBe(false)
    expect(hook.matcher({ path: '/get-session' } as never)).toBe(false)
  })

  it('puts the signed session token on the redirect to the app', async () => {
    const left = await run({ location: 'steuereule://auth-callback', setCookie: cookie() })
    const url = new URL(left!)
    expect(`${url.protocol}//${url.host}`).toBe('steuereule://auth-callback')
    // The token is the value of the session cookie, exactly what the bearer plugin answers a sign-in with.
    expect(url.searchParams.get(NATIVE_SIGN_IN_TOKEN_PARAM)).toBe(decodeURIComponent(SIGNED))
  })

  it('leaves a redirect to a web page alone: no token in a web address', async () => {
    expect(await run({ location: 'https://app.steuereule.example/', setCookie: cookie() })).toBeUndefined()
    expect(await run({ location: '/', setCookie: cookie() })).toBeUndefined()
  })

  it('adds nothing when no session was issued (a failed sign-in, an expired cookie)', async () => {
    expect(await run({ location: 'steuereule://auth-callback?error=access_denied' })).toBeUndefined()
    expect(await run({ location: 'steuereule://auth-callback', setCookie: `${SESSION_COOKIE}=; Max-Age=0; Path=/` })).toBeUndefined()
    expect(await run({ location: 'steuereule://auth-callback', setCookie: 'other=1; Path=/' })).toBeUndefined()
  })

  it('keeps the query the redirect already carries', async () => {
    const url = new URL((await run({ location: 'steuereule://auth-callback?x=1', setCookie: cookie() }))!)
    expect(url.searchParams.get('x')).toBe('1')
    expect(url.searchParams.has(NATIVE_SIGN_IN_TOKEN_PARAM)).toBe(true)
  })
})
