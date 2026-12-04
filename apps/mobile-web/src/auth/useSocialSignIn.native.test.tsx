// ADR-0122: in the app Sign in with Apple goes through the system sheet and an identity token; Google (and Apple on
// Android) through the system browser session that returns to steuereule://.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { createAppI18n } from '../i18n/app-i18n'
import { AuthClientProvider } from './AuthClientProvider'
import type { AppAuthClient } from './auth-client'
import { useSocialSignIn } from './useSocialSignIn'

const apple = vi.hoisted(() => ({ supported: true, result: { status: 'ok', token: 'apple-id-token' } as { status: string; token?: string } }))
const browser = vi.hoisted(() => ({ result: { status: 'ok', token: 'signed.session' } as { status: string; token?: string }, run: vi.fn() }))
const holder = vi.hoisted(() => ({ set: vi.fn(async () => undefined) }))
vi.mock('../lib/native/platform', () => ({ isNativeApp: () => true, currentNativePlatform: () => 'ios' }))
vi.mock('../lib/native/appleIdentity', () => ({
  appleIdentity: {
    get isSupported() {
      return apple.supported
    },
    request: async () => apple.result,
  },
}))
vi.mock('../lib/native/browserSignIn', () => ({
  browserSignIn: {
    isSupported: true,
    run: async (url: string) => {
      browser.run(url)
      return browser.result
    },
  },
}))
vi.mock('../lib/native/sessionTokenStore', () => ({ sessionTokenStore: holder }))

function setup() {
  const notify = vi.fn()
  const social = vi.fn(async (_body?: unknown) => ({ data: { url: 'https://accounts.example/authorize?state=1', redirect: false }, error: null as unknown }))
  const client = { signIn: { social }, $store: { notify } } as unknown as AppAuthClient
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={createAppI18n('de')}>
      <AuthClientProvider client={client}>{children}</AuthClientProvider>
    </I18nextProvider>
  )
  return { social, notify, hook: renderHook(() => useSocialSignIn(), { wrapper }) }
}

describe('social sign-in in the native app', () => {
  it('hands Apple’s identity token to better-auth instead of redirecting', async () => {
    apple.result = { status: 'ok', token: 'apple-id-token' }
    const { social, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('apple')))
    expect(error).toBeNull()
    expect(social).toHaveBeenCalledWith({ provider: 'apple', idToken: { token: 'apple-id-token' } })
  })

  it('stays silent when the user cancels Apple’s sheet', async () => {
    apple.result = { status: 'cancelled' }
    const { social, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('apple')))
    expect(error).toBeNull()
    expect(social).not.toHaveBeenCalled()
  })

  it('signs in with Google through the system browser and keeps the session token it brings back', async () => {
    browser.result = { status: 'ok', token: 'signed.session' }
    holder.set.mockClear()
    const { social, notify, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeNull()
    expect(social).toHaveBeenCalledWith({ provider: 'google', callbackURL: 'steuereule://auth-callback', errorCallbackURL: 'steuereule://auth-callback', disableRedirect: true })
    expect(browser.run).toHaveBeenCalledWith('https://accounts.example/authorize?state=1')
    expect(holder.set).toHaveBeenCalledWith('signed.session')
    expect(notify).toHaveBeenCalledWith('$sessionSignal')
  })

  it('signs in with Apple through the browser where there is no system sheet (Android)', async () => {
    apple.supported = false
    browser.result = { status: 'ok', token: 'signed.session' }
    const { social, hook } = setup()
    await act(async () => void (await hook.result.current.signIn('apple')))
    expect(social).toHaveBeenCalledWith(expect.objectContaining({ provider: 'apple', disableRedirect: true }))
    expect(social).not.toHaveBeenCalledWith({ provider: 'apple', idToken: expect.anything() })
    apple.supported = true
  })

  it('stays silent and keeps nothing when the person closes the browser', async () => {
    browser.result = { status: 'cancelled' }
    holder.set.mockClear()
    const { notify, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeNull()
    expect(holder.set).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
  })

  it('says so when the provider or the API refused, and keeps nothing', async () => {
    browser.result = { status: 'failed' }
    holder.set.mockClear()
    const { hook } = setup()
    let error: string | null = null
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeTruthy()
    expect(holder.set).not.toHaveBeenCalled()
  })

  it('says so when better-auth gives no authorization address', async () => {
    const { social, hook } = setup()
    social.mockResolvedValueOnce({ data: { url: '', redirect: false }, error: null })
    let error: string | null = null
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeTruthy()
  })
})
