import { useEffect } from 'react'
import { remindersControllerGetSettings } from '@steuereule/api-client'
import { useAccountSession } from '../../auth/useAccountSession'
import { isNativeApp } from '../native/platform'
import { browserSupportsWebPush, webPushManager, type WebPushManager } from './webPush'

/** Whether the signed-in account has web push switched on for any reminder. */
export async function hasWebPushConsent(): Promise<boolean> {
  const { data } = await remindersControllerGetSettings()
  return data.settings.some((row) => row.channel === 'web-push' && row.enabled)
}

/**
 * While an account is signed in: the subscription this browser holds is registered again, the web twin of
 * `usePushRegistration` (ADR-0118 amendment 2026-12-04). The server binds a subscription to the session that
 * registered it, so a new session must name it again or the reminders stop reaching this browser.
 */
export function useWebPushRestore(signedIn: boolean, manager: WebPushManager, hasConsent: () => Promise<boolean>): void {
  useEffect(() => {
    if (!signedIn) return
    void manager.restore(hasConsent)
  }, [signedIn, manager, hasConsent])
}

/** The web push effects of a signed-in browser session; renders nothing, and does nothing in the native app. */
export function WebPushSessionEffects({ native = isNativeApp() }: { readonly native?: boolean }): null {
  const { state } = useAccountSession()
  useWebPushRestore(!native && state.status === 'signed-in' && browserSupportsWebPush(), webPushManager, hasWebPushConsent)
  return null
}
