import { describe, expect, it } from 'vitest'
import { nativeSignInRedirect, parseNativeSignInRedirect } from './browserSignInRedirect'

const CALLBACK = 'https://www.steuereule.example/app/auth-callback'

describe('nativeSignInRedirect', () => {
  it('is the callback path on the web origin the build names', () => {
    expect(nativeSignInRedirect('https://www.steuereule.example')).toBe(CALLBACK)
    expect(nativeSignInRedirect('https://www.steuereule.example/ignored')).toBe(CALLBACK)
  })

  it('is none without an https origin: only a verified https link belongs to the app alone', () => {
    expect(nativeSignInRedirect(undefined)).toBeNull()
    expect(nativeSignInRedirect('')).toBeNull()
    expect(nativeSignInRedirect('http://localhost:8081')).toBeNull()
    expect(nativeSignInRedirect('steuereule://')).toBeNull()
    expect(nativeSignInRedirect('not a url')).toBeNull()
  })
})

describe('parseNativeSignInRedirect', () => {
  it('reads the one-time code the API put on the callback', () => {
    expect(parseNativeSignInRedirect(`${CALLBACK}?code=abc_DEF-123`, CALLBACK)).toEqual({ status: 'ok', code: 'abc_DEF-123' })
  })

  it.each([
    ['a provider error', `${CALLBACK}?error=access_denied`],
    ['a sign-in the app did not start', `${CALLBACK}?error=native_sign_in_unbound`],
    ['an error next to a code', `${CALLBACK}?code=abc&error=x`],
    ['no code', CALLBACK],
    ['an empty code', `${CALLBACK}?code=`],
    ['the old custom scheme', 'steuereule://auth-callback?code=abc'],
    ['another host', 'https://evil.example/app/auth-callback?code=abc'],
    ['another path on the host', 'https://www.steuereule.example/app/other?code=abc'],
    ['no address at all', 'not a url'],
  ])('is a failure for %s', (_name, url) => {
    expect(parseNativeSignInRedirect(url, CALLBACK)).toEqual({ status: 'failed' })
  })
})

it('distinguishes a retired provider on the configured callback only', () => {
  expect(parseNativeSignInRedirect(CALLBACK + '?error=PASSKEY_REQUIRED', CALLBACK)).toEqual({ status: 'passkey-required' })
  expect(parseNativeSignInRedirect('https://other.example/?error=PASSKEY_REQUIRED', CALLBACK)).toEqual({ status: 'failed' })
})
