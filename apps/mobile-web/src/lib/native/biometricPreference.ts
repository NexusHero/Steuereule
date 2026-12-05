import { preferenceStorage } from '../preferenceStorage'

/** Two flags, nothing secret: whether the lock is on, and whether the offer after the first sign-in was made. */
export const BIOMETRIC_LOCK_KEY = 'steuereule.biometricLock'
export const BIOMETRIC_OFFERED_KEY = 'steuereule.biometricOffered'

function readFlag(key: string): boolean {
  try {
    return preferenceStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    preferenceStorage.setItem(key, String(value))
  } catch {
    // storage disabled: the choice holds for this run only
  }
}

export const readBiometricLock = (): boolean => readFlag(BIOMETRIC_LOCK_KEY)
export const writeBiometricLock = (on: boolean): void => writeFlag(BIOMETRIC_LOCK_KEY, on)
export const readBiometricOffered = (): boolean => readFlag(BIOMETRIC_OFFERED_KEY)
export const writeBiometricOffered = (): void => writeFlag(BIOMETRIC_OFFERED_KEY, true)

/** Sign-out: the next account on this device is offered the lock again, and no lock outlives the session it guarded. */
export function forgetBiometricChoice(): void {
  try {
    preferenceStorage.removeItem(BIOMETRIC_LOCK_KEY)
    preferenceStorage.removeItem(BIOMETRIC_OFFERED_KEY)
  } catch {
    // nothing to forget
  }
}
