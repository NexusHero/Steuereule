// ADR-0122: in the app Sign in with Apple goes through the system sheet and an identity token, not a redirect.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { createAppI18n } from '../i18n/app-i18n'
import { AuthClientProvider } from './AuthClientProvider'
import type { AppAuthClient } from './auth-client'
import { useSocialSignIn } from './useSocialSignIn'

const apple = vi.hoisted(() => ({ result: { status: 'ok', token: 'apple-id-token' } as { status: string; token?: string } }))
vi.mock('../lib/native/platform', () => ({ isNativeApp: () => true, currentNativePlatform: () => 'ios' }))
vi.mock('../lib/native/appleIdentity', () => ({ appleIdentity: { isSupported: true, request: async () => apple.result } }))

function setup() {
  const social = vi.fn(async () => ({ error: null }))
  const client = { signIn: { social } } as unknown as AppAuthClient
  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={createAppI18n('de')}>
      <AuthClientProvider client={client}>{children}</AuthClientProvider>
    </I18nextProvider>
  )
  return { social, hook: renderHook(() => useSocialSignIn(), { wrapper }) }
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

  it('refuses a redirect provider in the app with the generic sentence', async () => {
    const { social, hook } = setup()
    let error: string | null = null
    await act(async () => void (error = await hook.result.current.signIn('google')))
    expect(error).toBeTruthy()
    expect(social).not.toHaveBeenCalled()
  })
})
