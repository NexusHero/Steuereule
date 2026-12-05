// ADR-0122 rule 5: the snapshot the system keeps for its app switcher shows no tax data. expo-screen-capture exists
// only in the app, so it is replaced by a fake that records its calls.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const device = vi.hoisted(() => ({
  platform: 'ios' as 'ios' | 'android' | null,
  enableAppSwitcherProtectionAsync: vi.fn(async (_blur?: number) => undefined),
  preventScreenCaptureAsync: vi.fn(async () => undefined),
}))
vi.mock('./platform', () => ({ currentNativePlatform: () => device.platform }))
vi.mock('expo-screen-capture', () => ({
  enableAppSwitcherProtectionAsync: device.enableAppSwitcherProtectionAsync,
  preventScreenCaptureAsync: device.preventScreenCaptureAsync,
}))

import { guardAppSwitcherSnapshot } from './appSwitcherPrivacy.native'

beforeEach(() => {
  device.enableAppSwitcherProtectionAsync.mockClear()
  device.preventScreenCaptureAsync.mockClear()
})

describe('guardAppSwitcherSnapshot (native)', () => {
  it('blurs the iOS window fully whenever the app is not active, and leaves screenshots alone', async () => {
    device.platform = 'ios'
    await guardAppSwitcherSnapshot()
    expect(device.enableAppSwitcherProtectionAsync).toHaveBeenCalledWith(1)
    expect(device.preventScreenCaptureAsync).not.toHaveBeenCalled()
  })

  it('marks the Android window secure, so recents show a blank card', async () => {
    device.platform = 'android'
    await guardAppSwitcherSnapshot()
    expect(device.preventScreenCaptureAsync).toHaveBeenCalledTimes(1)
    expect(device.enableAppSwitcherProtectionAsync).not.toHaveBeenCalled()
  })

  it('lets the app run on when the system refuses', async () => {
    device.platform = 'ios'
    device.enableAppSwitcherProtectionAsync.mockRejectedValueOnce(new Error('unavailable'))
    await expect(guardAppSwitcherSnapshot()).resolves.toBeUndefined()
  })
})
