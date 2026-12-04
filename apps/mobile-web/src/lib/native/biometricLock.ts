/**
 * The timing of the biometric lock (ADR-0122 rule 5). Pure: the hook feeds it the app-state changes.
 *
 * Once switched on, the app locks after five minutes in the background and at a cold start. The lock guards the
 * session token on the device; it is no second factor on the server (ADR-0117 is unchanged).
 */
export const BIOMETRIC_LOCK_AFTER_MS = 5 * 60 * 1000

export type AppStateName = 'active' | 'background' | 'inactive' | 'unknown' | 'extension'

export interface LockState {
  readonly locked: boolean
  /** When the app went to the background; null while it is in front. */
  readonly backgroundedAt: number | null
}

/** A cold start with the lock on begins locked: the token on the device is guarded from the first frame. */
export function initialLockState(enabled: boolean): LockState {
  return { locked: enabled, backgroundedAt: null }
}

/**
 * `inactive` (iOS: the control center, an incoming call, the app switcher on its way) changes nothing, because
 * the app is still in front or about to come back at once; only `background` starts the clock.
 */
export function nextLockState(state: LockState, next: AppStateName, now: number, enabled: boolean): LockState {
  if (!enabled) return { locked: false, backgroundedAt: null }
  if (next === 'background') return state.backgroundedAt === null ? { ...state, backgroundedAt: now } : state
  if (next === 'active') {
    const away = state.backgroundedAt === null ? 0 : now - state.backgroundedAt
    return { locked: state.locked || away >= BIOMETRIC_LOCK_AFTER_MS, backgroundedAt: null }
  }
  return state
}

export function unlocked(state: LockState): LockState {
  return { ...state, locked: false }
}
