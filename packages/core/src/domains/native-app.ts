/**
 * The contract between the native apps and the API (ADR-0122). Both sides import these names, so the headers, the
 * update refusal and the store products cannot drift apart.
 */

/** Header a native app sends with its version (semver, e.g. `2.0.0`). The web sends none. */
export const APP_VERSION_HEADER = 'x-app-version'
/** Header a native app sends with its platform. */
export const APP_PLATFORM_HEADER = 'x-app-platform'

export type NativePlatform = 'ios' | 'android'
export const NATIVE_PLATFORMS: readonly NativePlatform[] = ['ios', 'android']

/** @pure-helper — reads a header value back: anything else is no native platform. */
export function isNativePlatform(value: string | undefined): value is NativePlatform {
  return value !== undefined && (NATIVE_PLATFORMS as readonly string[]).includes(value)
}

/** The `code` of the 426 answer the API gives an app older than the minimum version (ADR-0122 rule 12). */
export const APP_UPDATE_REQUIRED_CODE = 'app-update-required'

/**
 * @pure-helper — whether `version` is older than `minimum` (both `major.minor.patch`; a missing part counts as 0).
 * An unreadable version is treated as too old: an app that cannot say its version cannot be trusted to be current.
 */
export function isAppVersionBelow(version: string, minimum: string): boolean {
  const parse = (v: string): number[] | null => {
    const parts = v.trim().split('.')
    if (parts.length === 0 || parts.length > 3) return null
    const numbers = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : Number.NaN))
    if (numbers.some(Number.isNaN)) return null
    while (numbers.length < 3) numbers.push(0)
    return numbers
  }
  const have = parse(version)
  const need = parse(minimum)
  if (need === null) return false
  if (have === null) return true
  for (let i = 0; i < 3; i++) {
    const a = have[i] ?? 0
    const b = need[i] ?? 0
    if (a !== b) return a < b
  }
  return false
}

/** The unlock tiers a store product stands for; the same tiers as the Stripe checkout (ADR-0101 §21). */
export type StoreUnlockTier = 'standard' | 'selbststaendig'

/**
 * The store product of each tier (ADR-0122 rule 7). One consumable product per tier: a purchase unlocks one tax
 * year, which the server learns from the purchase intent, not from the product. Same id on App Store and Google Play.
 */
export const STORE_PRODUCT_IDS: Readonly<Record<StoreUnlockTier, string>> = {
  standard: 'de.steuereule.unlock.standard',
  selbststaendig: 'de.steuereule.unlock.selbststaendig',
}
