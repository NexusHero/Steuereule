import { webPushSubscriptionsControllerRegister, webPushSubscriptionsControllerUnregister } from '@steuereule/api-client'

/** The worker file in `public/`; served from the root, so its scope is the whole app. */
export const PUSH_WORKER_URL = '/push-sw.js'

const JSON_HEADERS = { 'content-type': 'application/json' }

/** The VAPID public key comes base64url; the Push API wants the bytes. */
export function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export type WebPushPermission = 'granted' | 'denied' | 'default'

/** What the browser offers; injected so the logic runs without one. */
export interface BrowserPush {
  readonly isSupported: () => boolean
  readonly permission: () => WebPushPermission
  readonly requestPermission: () => Promise<WebPushPermission>
  /** The subscription of this browser for the worker, or null. */
  readonly current: () => Promise<PushSubscriptionJSON | null>
  readonly subscribe: (publicKey: Uint8Array<ArrayBuffer>) => Promise<PushSubscriptionJSON>
  /** Ends the browser's subscription; false when there was none. */
  readonly unsubscribe: () => Promise<boolean>
}

export interface WebPushApi {
  readonly register: (subscription: PushSubscriptionJSON) => Promise<void>
  readonly unregister: (endpoint: string) => Promise<void>
}

export const webPushApi: WebPushApi = {
  register: async (subscription) => {
    await webPushSubscriptionsControllerRegister({ headers: JSON_HEADERS, body: JSON.stringify({ endpoint: subscription.endpoint, keys: subscription.keys }) })
  },
  unregister: async (endpoint) => {
    await webPushSubscriptionsControllerUnregister({ headers: JSON_HEADERS, body: JSON.stringify({ endpoint }) })
  },
}

export type WebPushResult = 'subscribed' | 'denied' | 'unsupported'

export interface WebPushManager {
  /** Asks for the permission and subscribes this browser (the user just switched web push on). */
  readonly subscribe: (publicKey: string) => Promise<WebPushResult>
  /** Drops this browser from the account and ends its subscription. Never throws: sign-out must go on. */
  readonly unsubscribe: () => Promise<void>
  /**
   * After a sign-in or at the start of a signed-in app: registers the subscription this browser already has again,
   * because the server binds a subscription to the session that registered it and drops it when that session ends.
   * Only with the permission granted and the account's web-push consent on; never asks, never subscribes anew.
   * Never throws: true when it registered.
   */
  readonly restore: (hasConsent: () => Promise<boolean>) => Promise<boolean>
}

export function createWebPushManager(browser: BrowserPush, api: WebPushApi = webPushApi): WebPushManager {
  return {
    async subscribe(publicKey) {
      if (!browser.isSupported()) return 'unsupported'
      let permission = browser.permission()
      if (permission === 'default') permission = await browser.requestPermission()
      if (permission !== 'granted') return 'denied'
      const subscription = (await browser.current()) ?? (await browser.subscribe(urlBase64ToBytes(publicKey)))
      await api.register(subscription)
      return 'subscribed'
    },
    async unsubscribe() {
      try {
        if (!browser.isSupported()) return
        const subscription = await browser.current()
        if (subscription?.endpoint === undefined) return
        await api.unregister(subscription.endpoint).catch(() => undefined)
        await browser.unsubscribe()
      } catch {
        // The account's side is dropped at sign-out as well; a browser that fails here keeps no consent.
      }
    },
    async restore(hasConsent) {
      try {
        if (!browser.isSupported() || browser.permission() !== 'granted') return false
        // The consent of the account that is signed in now, not of whoever subscribed this browser before.
        if (!(await hasConsent())) return false
        const subscription = await browser.current()
        if (subscription?.endpoint === undefined) return false
        await api.register(subscription)
        return true
      } catch {
        // Tried again at the next start; the reminder still goes out by e-mail if that channel is on.
        return false
      }
    },
  }
}

/** Whether this browser can do web push at all (Push API, service workers, notifications). */
export function browserSupportsWebPush(scope: Partial<Window> & { navigator?: Partial<Navigator> } = globalThis as never): boolean {
  return typeof scope.navigator?.serviceWorker === 'object' && 'PushManager' in scope && 'Notification' in scope
}

const worker = () => navigator.serviceWorker.register(PUSH_WORKER_URL, { scope: '/' }).then(() => navigator.serviceWorker.ready)

export const browserPush: BrowserPush = {
  isSupported: () => browserSupportsWebPush(),
  permission: () => Notification.permission,
  requestPermission: () => Notification.requestPermission(),
  current: async () => (await (await worker()).pushManager.getSubscription())?.toJSON() ?? null,
  subscribe: async (publicKey) => (await (await worker()).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })).toJSON(),
  unsubscribe: async () => (await (await worker()).pushManager.getSubscription())?.unsubscribe() ?? false,
}

export const webPushManager: WebPushManager = createWebPushManager(browserPush)
