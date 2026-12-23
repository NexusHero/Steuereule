import * as Application from 'expo-application'
import Constants from 'expo-constants'
import type { NativeBootResult } from './bootNativeApp'
import { guardAppSwitcherSnapshot } from './appSwitcherPrivacy'
import { forgetBiometricChoice } from './biometricPreference'
import { createNativeFetch } from './nativeFetch'
import { currentNativePlatform } from './platform'
import { pushManager } from './pushManager'
import { sessionTokenStore } from '../session/sessionTokenStore'
import { reportUpdateRequired } from './updateRequired'

/** The installed version: the binary's own, which the store shows; the config's while running without a binary. */
function installedVersion(): string {
  return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0'
}

export function bootNativeApp({ apiBaseUrl }: { readonly apiBaseUrl: string }): NativeBootResult {
  const platform = currentNativePlatform()
  if (platform === null || sessionTokenStore === null) return { fetchImpl: undefined }
  void guardAppSwitcherSnapshot()

  const fetchImpl = createNativeFetch({
    baseFetch: globalThis.fetch.bind(globalThis),
    apiBaseUrl,
    platform,
    appVersion: installedVersion(),
    session: sessionTokenStore,
    onUpdateRequired: reportUpdateRequired,
    beforeSignOut: () => pushManager.unregister(),
    afterSignOut: forgetBiometricChoice,
  })
  // The generated client and `apiFetch` call the global fetch: it is the native one from here on.
  globalThis.fetch = fetchImpl
  return { fetchImpl }
}
