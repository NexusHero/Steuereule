import { useEffect } from 'react'
import type { PushDeviceManager } from './pushDevices'

export interface PushRegistrationSystem {
  readonly onTokenChange: (listener: (token: string) => void) => () => void
  readonly onNotificationOpened: (open: (url: string) => void) => () => void
}

/**
 * While an account is signed in: registers this device when notifications are already allowed (no prompt out of
 * the blue; the prompt comes with the profile switch), follows a rotated token, and opens the screen a tapped
 * notification names. Signed out: nothing is listened to.
 */
export function usePushRegistration(
  signedIn: boolean,
  manager: PushDeviceManager,
  system: PushRegistrationSystem,
  openUrl: (url: string) => void,
): void {
  useEffect(() => {
    if (!signedIn) return
    void manager.register({ prompt: false }).catch(() => undefined)
    const stopToken = system.onTokenChange((token) => void manager.replaceToken(token).catch(() => undefined))
    const stopOpen = system.onNotificationOpened(openUrl)
    return () => {
      stopToken()
      stopOpen()
    }
  }, [signedIn, manager, system, openUrl])
}
