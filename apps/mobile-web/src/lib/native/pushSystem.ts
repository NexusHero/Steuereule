import type { PushDeviceSystem } from './pushDevices'

/** No push in a browser (the web build keeps e-mail reminders only). */
export const pushDeviceSystem: PushDeviceSystem = {
  platform: null,
  getPermission: async () => 'denied',
  requestPermission: async () => 'denied',
  getDeviceToken: async () => null,
}

/** Listens for a rotated device token; nothing to listen to on the web. */
export function onDeviceTokenChange(_listener: (token: string) => void): () => void {
  return () => undefined
}

/** Where a tap on a notification leads: the app route the notification names; none on the web. */
export function onNotificationOpened(_open: (url: string) => void): () => void {
  return () => undefined
}
