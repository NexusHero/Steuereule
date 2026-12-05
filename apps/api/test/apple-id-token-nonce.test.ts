// ADR-0122: the app's Sign in with Apple sends the identity token with the raw nonce whose SHA-256 Apple signed into
// it. better-auth checks the nonce only when one is sent, so a token without it is refused before the provider runs.
import { describe, expect, it } from 'vitest'
import { refuseAppleIdTokenWithoutNonce } from '../src/auth/apple-id-token-nonce.js'

const refused = expect.objectContaining({ body: expect.objectContaining({ code: 'NONCE_REQUIRED' }) })

describe('refuseAppleIdTokenWithoutNonce', () => {
  it.each(['/sign-in/social', '/link-social'])('refuses an Apple identity token without a nonce on %s', (path) => {
    expect(() => refuseAppleIdTokenWithoutNonce(path, { provider: 'apple', idToken: { token: 'jwt' } })).toThrow(refused)
    expect(() => refuseAppleIdTokenWithoutNonce(path, { provider: 'apple', idToken: { token: 'jwt', nonce: '' } })).toThrow(refused)
    expect(() => refuseAppleIdTokenWithoutNonce(path, { provider: 'apple', idToken: { token: 'jwt', nonce: 5 } })).toThrow(refused)
  })

  it('lets an Apple identity token with its nonce through to the provider, which compares it', () => {
    expect(() => refuseAppleIdTokenWithoutNonce('/sign-in/social', { provider: 'apple', idToken: { token: 'jwt', nonce: 'raw-nonce' } })).not.toThrow()
  })

  it('leaves the redirect flow, other providers and other paths alone', () => {
    expect(() => refuseAppleIdTokenWithoutNonce('/sign-in/social', { provider: 'apple', callbackURL: '/app' })).not.toThrow()
    expect(() => refuseAppleIdTokenWithoutNonce('/sign-in/social', { provider: 'google', idToken: { token: 'jwt' } })).not.toThrow()
    expect(() => refuseAppleIdTokenWithoutNonce('/sign-in/email', { provider: 'apple', idToken: { token: 'jwt' } })).not.toThrow()
    expect(() => refuseAppleIdTokenWithoutNonce('/sign-in/social', undefined)).not.toThrow()
  })
})
