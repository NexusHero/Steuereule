import type { NativePlatform } from '@steuereule/core'

/** The Google Play package; the app id is the bundle id on the App Store side (app.config.ts). */
export const ANDROID_PACKAGE = 'de.steuereule.app'

/**
 * Where "Update" leads (ADR-0122 rule 12). The App Store address carries the numeric Apple id, which exists
 * only once the app is registered in App Store Connect: until then `EXPO_PUBLIC_IOS_STORE_URL` is unset and
 * the link falls back to the App Store itself, never to a made-up address.
 */
export function storeUrlFor(platform: NativePlatform, env: { readonly iosStoreUrl?: string | undefined } = {
  iosStoreUrl: process.env.EXPO_PUBLIC_IOS_STORE_URL,
}): string {
  if (platform === 'android') return `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`
  return env.iosStoreUrl !== undefined && env.iosStoreUrl !== '' ? env.iosStoreUrl : 'https://apps.apple.com/'
}
