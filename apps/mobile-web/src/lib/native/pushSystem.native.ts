import * as Notifications from 'expo-notifications'
import { currentNativePlatform } from './platform'
import type { PermissionState, PushDeviceSystem } from './pushDevices'

function permissionOf(status: Notifications.PermissionStatus): PermissionState {
  if (status === Notifications.PermissionStatus.GRANTED) return 'granted'
  return status === Notifications.PermissionStatus.UNDETERMINED ? 'undetermined' : 'denied'
}

/** The system's push: permission through expo-notifications, the NATIVE token (APNs / FCM), not an Expo push token. */
export const pushDeviceSystem: PushDeviceSystem = {
  platform: currentNativePlatform(),
  getPermission: async () => permissionOf((await Notifications.getPermissionsAsync()).status),
  requestPermission: async () => permissionOf((await Notifications.requestPermissionsAsync()).status),
  getDeviceToken: async () => {
    try {
      const { data } = await Notifications.getDevicePushTokenAsync()
      return typeof data === 'string' && data !== '' ? data : null
    } catch {
      return null
    }
  },
}

export function onDeviceTokenChange(listener: (token: string) => void): () => void {
  const subscription = Notifications.addPushTokenListener((token) => {
    if (typeof token.data === 'string') listener(token.data)
  })
  return () => subscription.remove()
}

/** A tap on a notification opens the `steuereule://` link the notification carries (ADR-0122, deep link). */
export function onNotificationOpened(open: (url: string) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    const url = response?.notification.request.content.data?.['url']
    if (typeof url === 'string' && url.startsWith('steuereule://')) open(url)
  }
  void Notifications.getLastNotificationResponseAsync().then(handle)
  const subscription = Notifications.addNotificationResponseReceivedListener(handle)
  return () => subscription.remove()
}
