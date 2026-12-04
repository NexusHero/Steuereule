import { Platform } from 'react-native'
import { isNativePlatform, type NativePlatform } from '@steuereule/core'

/**
 * The native platform the app runs on, or `null` in a browser (ADR-0122). Everything that differs between the
 * web build and the store apps asks here, so the question is answered in one place and tests can pass the OS in.
 */
export function nativePlatformOf(os: string): NativePlatform | null {
  return isNativePlatform(os) ? os : null
}

export function currentNativePlatform(): NativePlatform | null {
  return nativePlatformOf(Platform.OS)
}

export function isNativeApp(): boolean {
  return currentNativePlatform() !== null
}
