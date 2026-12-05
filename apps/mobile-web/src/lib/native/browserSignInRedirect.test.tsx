import { describe, expect, it } from 'vitest'
import { NATIVE_SIGN_IN_REDIRECT, parseNativeSignInRedirect } from './browserSignInRedirect'

describe('parseNativeSignInRedirect', () => {
  it('reads the one-time code the API put on the redirect to the app', () => {
    expect(parseNativeSignInRedirect(`${NATIVE_SIGN_IN_REDIRECT}?code=abc_DEF-123`)).toEqual({ status: 'ok', code: 'abc_DEF-123' })
  })

  it.each([
    ['a provider error', `${NATIVE_SIGN_IN_REDIRECT}?error=access_denied`],
    ['a sign-in the app did not start', `${NATIVE_SIGN_IN_REDIRECT}?error=native_sign_in_unbound`],
    ['an error next to a code', `${NATIVE_SIGN_IN_REDIRECT}?code=abc&error=x`],
    ['no code', NATIVE_SIGN_IN_REDIRECT],
    ['an empty code', `${NATIVE_SIGN_IN_REDIRECT}?code=`],
    ['a session token instead of a code (the old redirect)', `${NATIVE_SIGN_IN_REDIRECT}?token=abc.def`],
    ['another scheme', 'https://evil.example/auth-callback?code=abc'],
    ['another path of the app', 'steuereule://app/profil?code=abc'],
    ['no address at all', 'not a url'],
  ])('is a failure for %s', (_name, url) => {
    expect(parseNativeSignInRedirect(url)).toEqual({ status: 'failed' })
  })
})
