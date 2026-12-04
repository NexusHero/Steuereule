import { describe, expect, it, vi } from 'vitest'
import { browserSupportsWebPush, createWebPushManager, urlBase64ToBytes, type BrowserPush, type WebPushPermission } from './webPush'

const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'k', auth: 'a' } }

function setup(over: { supported?: boolean; permission?: WebPushPermission; after?: WebPushPermission; existing?: PushSubscriptionJSON | null } = {}) {
  let permission = over.permission ?? 'default'
  const browser: BrowserPush = {
    isSupported: () => over.supported ?? true,
    permission: () => permission,
    requestPermission: vi.fn(async () => (permission = over.after ?? 'granted')),
    current: vi.fn(async () => over.existing ?? null),
    subscribe: vi.fn(async () => SUB),
    unsubscribe: vi.fn(async () => true),
  }
  const api = { register: vi.fn(async () => undefined), unregister: vi.fn(async () => undefined) }
  return { browser, api, manager: createWebPushManager(browser, api) }
}

describe('the web push manager', () => {
  it('asks, subscribes with the public key and registers the subscription', async () => {
    const { manager, browser, api } = setup()
    expect(await manager.subscribe('AQAB')).toBe('subscribed')
    expect(browser.requestPermission).toHaveBeenCalled()
    expect(browser.subscribe).toHaveBeenCalledWith(new Uint8Array([1, 0, 1]))
    expect(api.register).toHaveBeenCalledWith(SUB)
  })

  it('reuses the browser subscription that exists', async () => {
    const { manager, browser, api } = setup({ permission: 'granted', existing: SUB })
    await manager.subscribe('AQAB')
    expect(browser.subscribe).not.toHaveBeenCalled()
    expect(api.register).toHaveBeenCalledWith(SUB)
  })

  it('says "denied" and registers nothing when the permission is refused or blocked', async () => {
    const asked = setup({ after: 'denied' })
    expect(await asked.manager.subscribe('AQAB')).toBe('denied')
    expect(asked.api.register).not.toHaveBeenCalled()
    const blocked = setup({ permission: 'denied' })
    expect(await blocked.manager.subscribe('AQAB')).toBe('denied')
    expect(blocked.browser.requestPermission).not.toHaveBeenCalled()
  })

  it('is unsupported where the browser has no Push API', async () => {
    expect(await setup({ supported: false }).manager.subscribe('AQAB')).toBe('unsupported')
  })

  it('drops the subscription from the account and the browser on sign-out', async () => {
    const { manager, browser, api } = setup({ permission: 'granted', existing: SUB })
    await manager.unsubscribe()
    expect(api.unregister).toHaveBeenCalledWith(SUB.endpoint)
    expect(browser.unsubscribe).toHaveBeenCalled()
  })

  it('does nothing on sign-out without a subscription, and never throws', async () => {
    const none = setup()
    await none.manager.unsubscribe()
    expect(none.api.unregister).not.toHaveBeenCalled()
    const broken = setup({ permission: 'granted', existing: SUB })
    vi.mocked(broken.browser.current).mockRejectedValueOnce(new Error('worker'))
    await expect(broken.manager.unsubscribe()).resolves.toBeUndefined()
  })

  it('still ends the browser subscription when the account call fails', async () => {
    const { manager, browser, api } = setup({ permission: 'granted', existing: SUB })
    api.unregister.mockRejectedValueOnce(new Error('offline'))
    await manager.unsubscribe()
    expect(browser.unsubscribe).toHaveBeenCalled()
  })
})

describe('helpers', () => {
  it('decodes base64url keys', () => {
    expect(Array.from(urlBase64ToBytes('-_8'))).toEqual([251, 255])
  })
  it('detects support from the Push API, service workers and notifications', () => {
    expect(browserSupportsWebPush({ navigator: { serviceWorker: {} as ServiceWorkerContainer }, PushManager: function PushManager() {}, Notification: function Notification() {} } as never)).toBe(true)
    expect(browserSupportsWebPush({ navigator: {} } as never)).toBe(false)
  })
})
