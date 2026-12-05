import * as LocalAuthentication from 'expo-local-authentication'
import type { BiometricAuth } from './biometricAuth'

export const biometricAuth: BiometricAuth = {
  isAvailable: async () => {
    try {
      return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync())
    } catch {
      return false
    }
  },
  authenticate: async (promptMessage) => {
    try {
      // `disableDeviceFallback: false`: after the biometrics fail, the device PIN is the way in (ADR-0122 rule 5).
      const result = await LocalAuthentication.authenticateAsync({ promptMessage, disableDeviceFallback: false })
      return result.success
    } catch {
      return false
    }
  },
}
