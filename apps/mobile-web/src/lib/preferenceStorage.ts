/**
 * The device storage for preferences (ADR-0122): the theme, haptics, panel widths, the year last chosen, a
 * half-finished e-mail verification. Never a token, a Steuer-ID or any tax data (ADR-0008): the session token
 * lives in the secure store only (`lib/session/session-token-storage.ts`).
 *
 * Web: `localStorage`, looked up on every call so a stubbed or blocked storage (private mode, CSP) is honoured.
 * Like `localStorage` it may throw; every caller keeps its try/catch and falls back to "no preference".
 * Native: `lib/preferenceStorage.native.ts` (a key-value store in the app sandbox).
 */
import type { PreferenceStorage } from './preferenceStorageTypes'

export type { PreferenceStorage }

export const preferenceStorage: PreferenceStorage = {
  getItem: (key) => globalThis.localStorage?.getItem(key) ?? null,
  setItem: (key, value) => void globalThis.localStorage?.setItem(key, value),
  removeItem: (key) => void globalThis.localStorage?.removeItem(key),
}
