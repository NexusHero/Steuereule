import { Linking } from 'react-native'
import { useAccountSession } from '../../auth/useAccountSession'
import { pushManager } from './pushManager'
import { onDeviceTokenChange, onNotificationOpened } from './pushSystem'
import { usePushRegistration } from './usePushRegistration'

const pushSystem = { onTokenChange: onDeviceTokenChange, onNotificationOpened }
const openUrl = (url: string) => void Linking.openURL(url)

/** The effects that belong to a signed-in native session; renders nothing, and does nothing on the web. */
export function NativeSessionEffects(): null {
  const { state } = useAccountSession()
  usePushRegistration(state.status === 'signed-in', pushManager, pushSystem, openUrl)
  return null
}
