import * as AppleAuthentication from 'expo-apple-authentication'
import { currentNativePlatform } from './platform'
import type { AppleIdentity } from './appleIdentity'

export type { AppleIdentity }

export const appleIdentity = {
  isSupported: currentNativePlatform() === 'ios',
  request: async (): Promise<AppleIdentity> => {
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      })
      return credential.identityToken !== null ? { status: 'ok', token: credential.identityToken } : { status: 'unavailable' }
    } catch (error) {
      return (error as { code?: string }).code === 'ERR_REQUEST_CANCELED' ? { status: 'cancelled' } : { status: 'unavailable' }
    }
  },
}
