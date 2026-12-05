// The system's authentication session for the provider's page (ADR-0122): the way back is steuereule://auth-callback.
import { describe, expect, it, vi } from 'vitest'

const web = vi.hoisted(() => ({ openAuthSessionAsync: vi.fn() }))
vi.mock('expo-web-browser', () => web)

import { browserSignIn } from './browserSignIn.native'
import { NATIVE_SIGN_IN_REDIRECT } from './browserSignInRedirect'

describe('browserSignIn (native)', () => {
  it('opens the provider page and waits for the redirect to the app', async () => {
    web.openAuthSessionAsync.mockResolvedValueOnce({ type: 'success', url: `${NATIVE_SIGN_IN_REDIRECT}?token=abc` })
    const result = await browserSignIn.run('https://accounts.example.test/auth')
    expect(web.openAuthSessionAsync).toHaveBeenCalledWith('https://accounts.example.test/auth', NATIVE_SIGN_IN_REDIRECT)
    expect(browserSignIn.isSupported).toBe(true)
    expect(result).toEqual({ status: 'ok', token: 'abc' })
  })

  it('reports a dismissed session as cancelled', async () => {
    web.openAuthSessionAsync.mockResolvedValueOnce({ type: 'cancel' })
    expect(await browserSignIn.run('https://accounts.example.test/auth')).toEqual({ status: 'cancelled' })
  })
})
