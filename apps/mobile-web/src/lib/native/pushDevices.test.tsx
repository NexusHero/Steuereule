import { describe, expect, it, vi } from 'vitest'
import { createPushDeviceManager, type PermissionState, type PushDeviceSystem } from './pushDevices'

function setup(options: { permission?: PermissionState; after?: PermissionState; token?: string | null; platform?: 'ios' | 'android' | null } = {}) {
  let permission = options.permission ?? 'granted'
  const system: PushDeviceSystem = {
    platform: options.platform === undefined ? 'ios' : options.platform,
    getPermission: async () => permission,
    requestPermission: vi.fn(async () => (permission = options.after ?? 'granted')),
    getDeviceToken: async () => (options.token === undefined ? 'apns-token-1' : options.token),
  }
  const api = { register: vi.fn(async () => undefined), unregister: vi.fn(async () => undefined) }
  return { system, api, manager: createPushDeviceManager(system, api) }
}

describe('the push device manager', () => {
  it('registers the native device token with its platform when notifications are allowed', async () => {
    const { manager, api } = setup()
    expect(await manager.register({ prompt: false })).toBe('registered')
    expect(api.register).toHaveBeenCalledWith('apns-token-1', 'ios')
  })

  it('does not ask for permission after a sign-in, and does not register without it', async () => {
    const { manager, api, system } = setup({ permission: 'undetermined' })
    expect(await manager.register({ prompt: false })).toBe('unavailable')
    expect(system.requestPermission).not.toHaveBeenCalled()
    expect(api.register).not.toHaveBeenCalled()
  })

  it('asks when the user switches a push reminder on, then registers', async () => {
    const { manager, api, system } = setup({ permission: 'undetermined', after: 'granted' })
    expect(await manager.register({ prompt: true })).toBe('registered')
    expect(system.requestPermission).toHaveBeenCalledTimes(1)
    expect(api.register).toHaveBeenCalled()
  })

  it('says "denied" when the user refuses, and registers nothing', async () => {
    const { manager, api } = setup({ permission: 'undetermined', after: 'denied' })
    expect(await manager.register({ prompt: true })).toBe('denied')
    expect(api.register).not.toHaveBeenCalled()
  })

  it('does not register the same token twice', async () => {
    const { manager, api } = setup()
    await manager.register({ prompt: false })
    await manager.register({ prompt: false })
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  it('is unavailable in the browser and without a token', async () => {
    expect(await setup({ platform: null }).manager.register({ prompt: true })).toBe('unavailable')
    expect(await setup({ token: null }).manager.register({ prompt: true })).toBe('unavailable')
  })

  it('drops the registered token on sign-out and survives a failing drop', async () => {
    const { manager, api } = setup()
    await manager.register({ prompt: false })
    api.unregister.mockRejectedValueOnce(new Error('offline'))
    await expect(manager.unregister()).resolves.toBeUndefined()
    expect(api.unregister).toHaveBeenCalledWith('apns-token-1')
    await manager.unregister()
    expect(api.unregister).toHaveBeenCalledTimes(1)
  })

  it('replaces a rotated token: new one registered, old one dropped', async () => {
    const { manager, api } = setup()
    await manager.register({ prompt: false })
    await manager.replaceToken('apns-token-2')
    expect(api.register).toHaveBeenLastCalledWith('apns-token-2', 'ios')
    expect(api.unregister).toHaveBeenCalledWith('apns-token-1')
  })
})
