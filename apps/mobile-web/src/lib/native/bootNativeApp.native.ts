import * as Application from 'expo-application'
import Constants from 'expo-constants'
import { createNativeSessionTokenStorage } from '../../auth/native-secure-store'
import type { NativeBootResult } from './bootNativeApp'
import { forgetBiometricChoice } from './biometricPreference'
import { createNativeFetch } from './nativeFetch'
import { currentNativePlatform } from './platform'
import { pushManager } from './pushManager'
import { createSessionTokenHolder } from './sessionTokenHolder'
import { reportUpdateRequired } from './updateRequired'

/** The installed version: the binary's own, which the store shows; the config's while running without a binary. */
function installedVersion(): string {
  return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0'
}

export function bootNativeApp({ apiBaseUrl }: { readonly apiBaseUrl: string }): NativeBootResult {
  const platform = currentNativePlatform()
  if (platform === null) return { fetchImpl: undefined }

  const fetchImpl = createNativeFetch({
    baseFetch: globalThis.fetch.bind(globalThis),
    apiBaseUrl,
    platform,
    appVersion: installedVersion(),
    session: createSessionTokenHolder(createNativeSessionTokenStorage()),
    onUpdateRequired: reportUpdateRequired,
    beforeSignOut: () => pushManager.unregister(),
    afterSignOut: forgetBiometricChoice,
  })
  // The generated client and `apiFetch` call the global fetch: it is the native one from here on.
  globalThis.fetch = fetchImpl
  return { fetchImpl }
}
