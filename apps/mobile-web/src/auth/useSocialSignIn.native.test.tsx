// ADR-0122: in the app Sign in with Apple goes through the system sheet and an identity token; Google (and Apple on
// Android) through the system browser session that returns to the app's https callback with a one-time code, which the app
// trades together with its PKCE verifier.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { createAppI18n } from '../i18n/app-i18n'
import { AuthClientProvider } from './AuthClientProvider'
import type { AppAuthClient } from './auth-client'
import { useSocialSignIn } from './useSocialSignIn'

const apple = vi.hoisted(() => ({ supported: true, result: { status: 'ok', token: 'apple-id-token', nonce: 'raw-nonce' } as { status: string; token?: string; nonce?: string } }))
const browser = vi.hoisted(() => ({ result: { status: 'ok', code: 'one-time-code' } as { status: string; code?: string }, run: vi.fn() }))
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
    run: async (url: string, redirect: string) => {
      browser.run(url, redirect)
      return browser.result
    },
  },
}))
vi.mock('../lib/session/sessionTokenStore', () => ({ sessionTokenStore: holder }))
vi.mock('../lib/native/browserSignInRedirect', async (original) => ({
  ...(await original<typeof import('../lib/native/browserSignInRedirect')>()),
  nativeSignInRedirect: () => 'https://www.steuereule.example/app/auth-callback',
}))
vi.mock('../lib/native/pkce', () => ({ createPkcePair: async () => ({ verifier: 'the-verifier', challenge: 'the-challenge' }) }))

function setup() {
  const notify = vi.fn()
  const social = vi.fn(async (_body?: unknown, _options?: unknown) => ({ data: { url: 'https://accounts.example/authorize?state=1', redirect: false }, error: null as unknown }))
  const $fetch = vi.fn(async (_path: string, _options?: unknown) => ({ data: { status: true }, error: null as unknown }))
  const client = { signIn: { social }, $fetch, $store: { notify } } as unknown as AppAuthClient
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={createAppI18n('de')}>
      <AuthClientProvider client={client}>{children}</AuthClientProvider>
    </I18nextProvider>
  )
  return { social, $fetch, notify, hook: renderHook(() => useSocialSignIn(), { wrapper }) }
}

describe('social sign-in in the native app', () => {
  it('hands Apple’s identity token to better-auth instead of redirecting', async () => {
    apple.result = { status: 'ok', token: 'apple-id-token', nonce: 'raw-nonce' }
    const { social, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('apple')))
    expect(error).toBeNull()
    expect(social).toHaveBeenCalledWith({ provider: 'apple', idToken: { token: 'apple-id-token', nonce: 'raw-nonce' } })
  })

  it('stays silent when the user cancels Apple’s sheet', async () => {
    apple.result = { status: 'cancelled' }
    const { social, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('apple')))
    expect(error).toBeNull()
    expect(social).not.toHaveBeenCalled()
  })

  it('signs in with Google through the system browser and trades the code it brings back with the verifier', async () => {
    browser.result = { status: 'ok', code: 'one-time-code' }
    const { social, $fetch, notify, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeNull()
    expect(social).toHaveBeenCalledWith(
      { provider: 'google', callbackURL: 'https://www.steuereule.example/app/auth-callback', errorCallbackURL: 'https://www.steuereule.example/app/auth-callback', disableRedirect: true },
      { headers: { 'x-native-sign-in-challenge': 'the-challenge' } },
    )
    expect(browser.run).toHaveBeenCalledWith('https://accounts.example/authorize?state=1', 'https://www.steuereule.example/app/auth-callback')
    // The token comes in the answer's header, which the app's fetch keeps; the code alone is worth nothing.
    expect($fetch).toHaveBeenCalledWith('/native/sign-in/exchange', { method: 'POST', body: { code: 'one-time-code', verifier: 'the-verifier' } })
    expect(notify).toHaveBeenCalledWith('$sessionSignal')
  })

  it('says so when the server refuses the code', async () => {
    browser.result = { status: 'ok', code: 'one-time-code' }
    const { $fetch, notify, hook } = setup()
    $fetch.mockResolvedValueOnce({ data: null as never, error: { status: 401 } })
    let error: string | null = null
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeTruthy()
    expect(notify).not.toHaveBeenCalled()
  })

  it('signs in with Apple through the browser where there is no system sheet (Android)', async () => {
    apple.supported = false
    browser.result = { status: 'ok', code: 'one-time-code' }
    const { social, hook } = setup()
    await act(async () => void (await hook.result.current.signIn('apple')))
    expect(social).toHaveBeenCalledWith(expect.objectContaining({ provider: 'apple', disableRedirect: true }), expect.anything())
    expect(social).not.toHaveBeenCalledWith({ provider: 'apple', idToken: expect.anything() })
    apple.supported = true
  })

  it('stays silent and keeps nothing when the person closes the browser', async () => {
    browser.result = { status: 'cancelled' }
    const { notify, hook } = setup()
    let error: string | null = 'x'
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeNull()
    expect(notify).not.toHaveBeenCalled()
  })

  it('says so when the provider or the API refused, and keeps nothing', async () => {
    browser.result = { status: 'failed' }
    const { hook } = setup()
    let error: string | null = null
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeTruthy()
  })

  it('says so when better-auth gives no authorization address', async () => {
    const { social, hook } = setup()
    social.mockResolvedValueOnce({ data: { url: '', redirect: false }, error: null })
    let error: string | null = null
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeTruthy()
  })
})

it.each(['apple', 'google'] as const)('guides retired %s users to their browser passkey', async provider => {
  const { social, hook, $fetch } = setup()
  apple.result = { status: 'ok', token: 'apple-id-token', nonce: 'raw-nonce' }
  browser.result = { status: 'passkey-required' }
  if (provider === 'apple') social.mockResolvedValueOnce({ data: { url: '', redirect: false }, error: { code: 'PASSKEY_REQUIRED' } })
  let message: string | null = null
  await act(async () => { message = await hook.result.current.signIn(provider) })
  expect(message).toMatch(/Passkey im Browser/)
  expect($fetch).not.toHaveBeenCalled()
})
