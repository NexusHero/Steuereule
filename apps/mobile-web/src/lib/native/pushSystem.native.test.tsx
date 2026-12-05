// The system push of the app: permission and the NATIVE device token through expo-notifications.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const notifications = vi.hoisted(() => ({
  listeners: { token: null as null | ((token: { data: unknown }) => void), response: null as null | ((response: unknown) => void) },
  removed: [] as string[],
  getPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  requestPermissionsAsync: vi.fn(async () => ({ status: 'granted' })),
  getDevicePushTokenAsync: vi.fn(async () => ({ data: 'apns-token' }) as { data: unknown }),
  getLastNotificationResponseAsync: vi.fn(async () => null as unknown),
}))
vi.mock('expo-notifications', () => ({
  PermissionStatus: { GRANTED: 'granted', UNDETERMINED: 'undetermined', DENIED: 'denied' },
  getPermissionsAsync: notifications.getPermissionsAsync,
  requestPermissionsAsync: notifications.requestPermissionsAsync,
  getDevicePushTokenAsync: notifications.getDevicePushTokenAsync,
  getLastNotificationResponseAsync: notifications.getLastNotificationResponseAsync,
  addPushTokenListener: (listener: (token: { data: unknown }) => void) => {
    notifications.listeners.token = listener
    return { remove: () => notifications.removed.push('token') }
  },
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    notifications.listeners.response = listener
    return { remove: () => notifications.removed.push('response') }
  },
}))
vi.mock('./platform', () => ({ currentNativePlatform: () => 'ios' }))

import { onDeviceTokenChange, onNotificationOpened, pushDeviceSystem } from './pushSystem.native'

const tapped = (url: unknown) => ({ notification: { request: { content: { data: { url } } } } })

beforeEach(() => {
  notifications.removed.length = 0
  notifications.getLastNotificationResponseAsync.mockResolvedValue(null)
})

describe('pushDeviceSystem', () => {
  it('names the platform and maps the system permission to granted, undetermined or denied', async () => {
    expect(pushDeviceSystem.platform).toBe('ios')
    expect(await pushDeviceSystem.getPermission()).toBe('granted')
    notifications.getPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' })
    expect(await pushDeviceSystem.getPermission()).toBe('undetermined')
    notifications.requestPermissionsAsync.mockResolvedValueOnce({ status: 'denied' })
    expect(await pushDeviceSystem.requestPermission()).toBe('denied')
  })

  it('hands over the native token, and null for an empty one, a non-string one or a failure', async () => {
    expect(await pushDeviceSystem.getDeviceToken()).toBe('apns-token')
    notifications.getDevicePushTokenAsync.mockResolvedValueOnce({ data: '' })
    expect(await pushDeviceSystem.getDeviceToken()).toBeNull()
    notifications.getDevicePushTokenAsync.mockResolvedValueOnce({ data: 5 })
    expect(await pushDeviceSystem.getDeviceToken()).toBeNull()
    notifications.getDevicePushTokenAsync.mockRejectedValueOnce(new Error('no token'))
    expect(await pushDeviceSystem.getDeviceToken()).toBeNull()
  })
})

describe('onDeviceTokenChange', () => {
  it('passes a rotated string token on, ignores anything else, and stops listening', () => {
    const listener = vi.fn()
    const off = onDeviceTokenChange(listener)
    notifications.listeners.token!({ data: 'new-token' })
    notifications.listeners.token!({ data: 42 })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('new-token')
    off()
    expect(notifications.removed).toEqual(['token'])
  })
})

describe('onNotificationOpened', () => {
  it('opens the steuereule link of the notification that started the app and of later taps', async () => {
    notifications.getLastNotificationResponseAsync.mockResolvedValue(tapped('steuereule://app/profil'))
    const open = vi.fn()
    const off = onNotificationOpened(open)
    await vi.waitFor(() => expect(open).toHaveBeenCalledWith('steuereule://app/profil'))
    notifications.listeners.response!(tapped('steuereule://app/steuerjahr/2025/bescheid'))
    expect(open).toHaveBeenLastCalledWith('steuereule://app/steuerjahr/2025/bescheid')
    off()
    expect(notifications.removed).toEqual(['response'])
  })

  it('never follows a link of another scheme, a missing link or no tap at all', async () => {
    const open = vi.fn()
    onNotificationOpened(open)
    await Promise.resolve()
    notifications.listeners.response!(tapped('https://evil.example'))
    notifications.listeners.response!(tapped(undefined))
    notifications.listeners.response!(null)
    expect(open).not.toHaveBeenCalled()
  })
})
