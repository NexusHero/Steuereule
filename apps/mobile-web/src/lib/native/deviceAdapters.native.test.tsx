// The thin expo adapters of the app, each against a fake of its expo module: biometrics, Apple sign-in, the text
// recognition, the key-value store of the preferences and the speech of the device.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const expo = vi.hoisted(() => ({
  hasHardwareAsync: vi.fn(async () => true),
  isEnrolledAsync: vi.fn(async () => true),
  authenticateAsync: vi.fn(async () => ({ success: true })),
  signInAsync: vi.fn(),
  extractTextFromImage: vi.fn(async () => ['Zeile']),
  speak: vi.fn(),
  stop: vi.fn(),
  getAvailableVoicesAsync: vi.fn(async () => [{ identifier: 'v1', language: 'de-DE' }]),
  store: new Map<string, string>(),
}))
vi.mock('expo-local-authentication', () => expo)
vi.mock('expo-apple-authentication', () => ({
  signInAsync: expo.signInAsync,
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}))
vi.mock('expo-crypto', async () => {
  const { createHash } = await import('node:crypto')
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytes: (count: number) => Uint8Array.from({ length: count }, (_, i) => i),
    digest: async (_algorithm: string, data: Uint8Array) => {
      const digest = createHash('sha256').update(data).digest()
      return digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength)
    },
  }
})
vi.mock('expo-text-extractor', () => ({ extractTextFromImage: expo.extractTextFromImage, isSupported: true }))
vi.mock('expo-speech', () => ({ speak: expo.speak, stop: expo.stop, getAvailableVoicesAsync: expo.getAvailableVoicesAsync }))
vi.mock('expo-sqlite/kv-store', () => ({
  default: {
    getItemSync: (key: string) => expo.store.get(key) ?? null,
    setItemSync: (key: string, value: string) => void expo.store.set(key, value),
    removeItemSync: (key: string) => void expo.store.delete(key),
  },
}))
vi.mock('./platform', () => ({ currentNativePlatform: () => 'ios' }))

import { biometricAuth } from './biometricAuth.native'
import { appleIdentity } from './appleIdentity.native'
import { textRecognition } from './textRecognition.native'
import { preferenceStorage } from '../preferenceStorage.native'
import { deviceSpeech } from '../readAloud/speechDevice.native'

beforeEach(() => {
  expo.hasHardwareAsync.mockResolvedValue(true)
  expo.isEnrolledAsync.mockResolvedValue(true)
  expo.authenticateAsync.mockResolvedValue({ success: true })
})

describe('biometricAuth (native)', () => {
  it('is available with hardware and an enrolled biometric, and not otherwise or on error', async () => {
    expect(await biometricAuth.isAvailable()).toBe(true)
    expo.isEnrolledAsync.mockResolvedValueOnce(false)
    expect(await biometricAuth.isAvailable()).toBe(false)
    expo.hasHardwareAsync.mockRejectedValueOnce(new Error('x'))
    expect(await biometricAuth.isAvailable()).toBe(false)
  })

  it('prompts with the message, allows the device PIN as fallback, and says no on failure or error', async () => {
    expect(await biometricAuth.authenticate('Entsperren')).toBe(true)
    expect(expo.authenticateAsync).toHaveBeenCalledWith({ promptMessage: 'Entsperren', disableDeviceFallback: false })
    expo.authenticateAsync.mockResolvedValueOnce({ success: false })
    expect(await biometricAuth.authenticate('x')).toBe(false)
    expo.authenticateAsync.mockRejectedValueOnce(new Error('x'))
    expect(await biometricAuth.authenticate('x')).toBe(false)
  })
})

describe('appleIdentity (native)', () => {
  it('is supported on iOS only and hands over the identity token with the raw nonce whose SHA-256 Apple got', async () => {
    expect(appleIdentity.isSupported).toBe(true)
    expo.signInAsync.mockResolvedValueOnce({ identityToken: 'jwt' })
    const identity = await appleIdentity.request()
    const raw = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0')).join('')
    expect(identity).toEqual({ status: 'ok', token: 'jwt', nonce: raw })
    const { createHash } = await import('node:crypto')
    expect(expo.signInAsync).toHaveBeenCalledWith({ requestedScopes: [0, 1], nonce: createHash('sha256').update(raw).digest('hex') })
  })

  it('tells a cancelled sheet from an unavailable sign-in', async () => {
    expo.signInAsync.mockResolvedValueOnce({ identityToken: null })
    expect(await appleIdentity.request()).toEqual({ status: 'unavailable' })
    expo.signInAsync.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ERR_REQUEST_CANCELED' }))
    expect(await appleIdentity.request()).toEqual({ status: 'cancelled' })
    expo.signInAsync.mockRejectedValueOnce(new Error('x'))
    expect(await appleIdentity.request()).toEqual({ status: 'unavailable' })
  })
})

describe('textRecognition (native)', () => {
  it('reads the lines of an image through the system', async () => {
    expect(textRecognition.isSupported).toBe(true)
    expect(await textRecognition.recognizeLines('file:///p.png')).toEqual(['Zeile'])
  })
})

describe('preferenceStorage (native)', () => {
  it('stores, reads and removes a preference synchronously', () => {
    preferenceStorage.setItem('k', 'v')
    expect(preferenceStorage.getItem('k')).toBe('v')
    preferenceStorage.removeItem('k')
    expect(preferenceStorage.getItem('k')).toBeNull()
  })
})

describe('deviceSpeech (native)', () => {
  it('is one device for the whole app, backed by the system speech', async () => {
    const device = deviceSpeech()
    expect(device).toBe(deviceSpeech())
    await vi.waitFor(() => expect(expo.getAvailableVoicesAsync).toHaveBeenCalled())
  })
})
