import { useCallback, useEffect, useRef, useState } from 'react'
import { initialLockState, nextLockState, unlocked, type AppStateName, type LockState } from './biometricLock'

export interface AppStateSource {
  readonly subscribe: (listener: (state: AppStateName) => void) => () => void
}

export interface BiometricLockDeps {
  readonly appState: AppStateSource
  /** Whether the lock is on; read again at every change, so the profile switch takes effect at once. */
  readonly isEnabled: () => boolean
  readonly now: () => number
}

export interface BiometricLock {
  readonly locked: boolean
  /** Marks the app open again after the user passed the biometrics. */
  readonly unlock: () => void
}

/** The lock state of the running app, driven by the app going to the background and coming back. */
export function useBiometricLock({ appState, isEnabled, now }: BiometricLockDeps): BiometricLock {
  const [state, setState] = useState<LockState>(() => initialLockState(isEnabled()))
  const enabledRef = useRef(isEnabled)
  enabledRef.current = isEnabled

  useEffect(
    () => appState.subscribe((next) => setState((current) => nextLockState(current, next, now(), enabledRef.current()))),
    [appState, now],
  )

  const unlock = useCallback(() => setState((current) => unlocked(current)), [])
  return { locked: state.locked && isEnabled(), unlock }
}
