import { describe, expect, it } from 'vitest'
import { NATIVE_SIGN_IN_REDIRECT, parseNativeSignInRedirect } from './browserSignInRedirect'

describe('parseNativeSignInRedirect', () => {
  it('reads the session token the API put on the redirect to the app', () => {
    expect(parseNativeSignInRedirect(`${NATIVE_SIGN_IN_REDIRECT}?token=abc.def%2B%3D`)).toEqual({ status: 'ok', token: 'abc.def+=' })
  })

  it.each([
    ['a provider error', `${NATIVE_SIGN_IN_REDIRECT}?error=access_denied`],
    ['an error next to a token', `${NATIVE_SIGN_IN_REDIRECT}?token=abc&error=x`],
    ['no token', NATIVE_SIGN_IN_REDIRECT],
    ['an empty token', `${NATIVE_SIGN_IN_REDIRECT}?token=`],
    ['another scheme', 'https://evil.example/auth-callback?token=abc'],
    ['another path of the app', 'steuereule://app/profil?token=abc'],
    ['no address at all', 'not a url'],
  ])('is a failure for %s', (_name, url) => {
    expect(parseNativeSignInRedirect(url)).toEqual({ status: 'failed' })
  })
})
