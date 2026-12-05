import type { NativePlatform } from '@steuereule/core'

/**
 * The shape of a push token per platform (ADR-0122 rule 11). APNs device tokens are hex (32 bytes today, Apple keeps
 * the length open); FCM registration tokens are letters, digits and `:_-`. Neither ever holds `/ ? # .` or `%`, so a
 * token that passes cannot change the APNs request path it is put into.
 */
const SHAPES: Readonly<Record<NativePlatform, RegExp>> = {
  ios: /^[0-9a-fA-F]{64,200}$/,
  android: /^[A-Za-z0-9_:-]{32,4096}$/,
}

export function isPushTokenOf(platform: NativePlatform, token: unknown): token is string {
  return typeof token === 'string' && SHAPES[platform].test(token)
}

/** A token of either platform: what sign-out may name (the request carries no platform). */
export function isPushToken(token: unknown): token is string {
  return isPushTokenOf('ios', token) || isPushTokenOf('android', token)
}
