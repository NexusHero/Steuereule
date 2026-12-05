// The system's authentication session for the provider's page (ADR-0122): the way back is the app's https callback.
import { describe, expect, it, vi } from 'vitest'

const web = vi.hoisted(() => ({ openAuthSessionAsync: vi.fn() }))
vi.mock('expo-web-browser', () => web)

import { browserSignIn } from './browserSignIn.native'
const CALLBACK = 'https://www.steuereule.example/app/auth-callback'

describe('browserSignIn (native)', () => {
  it('opens the provider page and waits for the redirect to the app', async () => {
    web.openAuthSessionAsync.mockResolvedValueOnce({ type: 'success', url: `${CALLBACK}?code=abc` })
    const result = await browserSignIn.run('https://accounts.example.test/auth', CALLBACK)
    expect(web.openAuthSessionAsync).toHaveBeenCalledWith('https://accounts.example.test/auth', CALLBACK)
    expect(browserSignIn.isSupported).toBe(true)
    expect(result).toEqual({ status: 'ok', code: 'abc' })
  })

  it('reports a dismissed session as cancelled', async () => {
    web.openAuthSessionAsync.mockResolvedValueOnce({ type: 'cancel' })
    expect(await browserSignIn.run('https://accounts.example.test/auth', CALLBACK)).toEqual({ status: 'cancelled' })
  })
})
