// The boot of the native app: from here on every request goes through the native fetch (ADR-0122).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const boot = vi.hoisted(() => ({
  platform: 'ios' as 'ios' | null,
  store: { token: 't' } as object | null,
  version: '1.2.3' as string | null,
  created: [] as Array<Record<string, unknown>>,
  nativeFetch: vi.fn(),
  unregister: vi.fn(async () => undefined),
  forget: vi.fn(),
  guardSnapshot: vi.fn(async () => undefined),
}))
vi.mock('expo-application', () => ({
  get nativeApplicationVersion() {
    return boot.version
  },
}))
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '9.9.9' } } }))
vi.mock('./platform', () => ({ currentNativePlatform: () => boot.platform }))
vi.mock('../session/sessionTokenStore', () => ({
  get sessionTokenStore() {
    return boot.store
  },
}))
vi.mock('./pushManager', () => ({ pushManager: { unregister: boot.unregister } }))
vi.mock('./biometricPreference', () => ({ forgetBiometricChoice: boot.forget }))
vi.mock('./appSwitcherPrivacy', () => ({ guardAppSwitcherSnapshot: boot.guardSnapshot }))
vi.mock('./updateRequired', () => ({ reportUpdateRequired: vi.fn() }))
vi.mock('./nativeFetch', () => ({
  createNativeFetch: (options: Record<string, unknown>) => {
    boot.created.push(options)
    return boot.nativeFetch
  },
}))

import { bootNativeApp } from './bootNativeApp.native'

const originalFetch = globalThis.fetch
beforeEach(() => {
  boot.platform = 'ios'
  boot.store = { token: 't' }
  boot.version = '1.2.3'
  boot.created.length = 0
  boot.guardSnapshot.mockClear()
})
afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('bootNativeApp (native)', () => {
  it('makes the native fetch the global one, carrying the platform, the installed version and the sign-out hooks', async () => {
    const result = bootNativeApp({ apiBaseUrl: 'https://api.example.test' })
    expect(result.fetchImpl).toBe(boot.nativeFetch)
    expect(globalThis.fetch).toBe(boot.nativeFetch)
    expect(boot.created[0]).toMatchObject({ apiBaseUrl: 'https://api.example.test', platform: 'ios', appVersion: '1.2.3', session: boot.store })
    await (boot.created[0]!['beforeSignOut'] as () => Promise<void>)()
    expect(boot.unregister).toHaveBeenCalled()
    ;(boot.created[0]!['afterSignOut'] as () => void)()
    expect(boot.forget).toHaveBeenCalled()
  })

  it('keeps the tax data out of the app switcher from the start', () => {
    bootNativeApp({ apiBaseUrl: 'https://api.example.test' })
    expect(boot.guardSnapshot).toHaveBeenCalledTimes(1)
  })

  it('falls back to the version of the config when it runs without a binary', () => {
    boot.version = null
    bootNativeApp({ apiBaseUrl: 'https://api.example.test' })
    expect(boot.created[0]).toMatchObject({ appVersion: '9.9.9' })
  })

  it('changes nothing in a browser or without a place for the token', () => {
    boot.platform = null
    expect(bootNativeApp({ apiBaseUrl: 'x' })).toEqual({ fetchImpl: undefined })
    boot.platform = 'ios'
    boot.store = null
    expect(bootNativeApp({ apiBaseUrl: 'x' })).toEqual({ fetchImpl: undefined })
    expect(globalThis.fetch).toBe(originalFetch)
    expect(boot.guardSnapshot).not.toHaveBeenCalled()
  })
})
