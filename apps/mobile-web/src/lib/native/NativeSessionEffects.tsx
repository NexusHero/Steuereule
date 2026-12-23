import { Linking } from 'react-native'
import { pushManager } from './pushManager'
import { onDeviceTokenChange, onNotificationOpened } from './pushSystem'
import { usePushRegistration } from './usePushRegistration'

const pushSystem = { onTokenChange: onDeviceTokenChange, onNotificationOpened }
const openUrl = (url: string) => void Linking.openURL(url)

/** The effects that belong to a signed-in native session; renders nothing, and does nothing on the web. */
export function NativeSessionEffects({ signedIn }: { readonly signedIn: boolean }): null {
  usePushRegistration(signedIn, pushManager, pushSystem, openUrl)
  return null
}
