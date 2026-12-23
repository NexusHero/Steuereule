// #669 review: the token in a header is for the native app only, and a bearer must carry the server's signature.
import { createHmac } from 'node:crypto'
import { APP_PLATFORM_HEADER } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import { isNativeClient, isSignedSessionToken } from '../src/session/session-token-scope.js'

const SECRET = 'scope-secret-at-least-32-characters-long'
const COOKIE = 'better-auth.session_token'
const sign = (value: string) => createHmac('sha256', SECRET).update(value).digest('base64')

describe('isSignedSessionToken', () => {
  it('accepts the signature in base64, without padding and in base64url', () => {
    const signature = sign('abc')
    expect(isSignedSessionToken(`abc.${signature}`, SECRET)).toBe(true)
    expect(isSignedSessionToken(`abc.${signature.replace(/=+$/, '')}`, SECRET)).toBe(true)
    expect(isSignedSessionToken(`abc.${Buffer.from(signature, 'base64').toString('base64url')}`, SECRET)).toBe(true)
  })

  it('refuses another value, another secret, and anything after the padding', () => {
    expect(isSignedSessionToken(`abd.${sign('abc')}`, SECRET)).toBe(false)
    expect(isSignedSessionToken(`abc.${createHmac('sha256', 'other').update('abc').digest('base64')}`, SECRET)).toBe(false)
    expect(isSignedSessionToken(`abc.${sign('abc')}x`, SECRET)).toBe(false)
    expect(isSignedSessionToken('abc', SECRET)).toBe(false)
  })
})

describe('isNativeClient', () => {
  const headers = (entries: Record<string, string>) => new Headers(entries)

  it('is the app: its platform, no Origin', () => {
    expect(isNativeClient(headers({ [APP_PLATFORM_HEADER]: 'ios' }), 'POST', COOKIE)).toBe(true)
    expect(isNativeClient(headers({ [APP_PLATFORM_HEADER]: 'android' }), 'GET', COOKIE)).toBe(true)
  })

  it('is not a browser, whatever platform its script names', () => {
    expect(isNativeClient(headers({}), 'POST', COOKIE)).toBe(false)
    expect(isNativeClient(headers({ [APP_PLATFORM_HEADER]: 'ios', origin: 'https://app.example' }), 'POST', COOKIE)).toBe(false)
    // A same-origin GET has no Origin, but it refreshes the browser's own cookie session.
    expect(isNativeClient(headers({ [APP_PLATFORM_HEADER]: 'ios', cookie: `${COOKIE}=a.b` }), 'GET', COOKIE)).toBe(false)
  })

  it('is still the app when an old session cookie lingers in its cookie jar at sign-in', () => {
    expect(isNativeClient(headers({ [APP_PLATFORM_HEADER]: 'ios', cookie: `${COOKIE}=a.b` }), 'POST', COOKIE)).toBe(true)
  })
})
