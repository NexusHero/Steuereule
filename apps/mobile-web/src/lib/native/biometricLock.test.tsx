import { describe, expect, it } from 'vitest'
import { BIOMETRIC_LOCK_AFTER_MS, initialLockState, nextLockState, unlocked } from './biometricLock'

const T0 = 1_000_000

describe('the biometric lock timing', () => {
  it('starts locked at a cold start when the lock is on, open when it is off', () => {
    expect(initialLockState(true).locked).toBe(true)
    expect(initialLockState(false).locked).toBe(false)
  })

  it('does not lock when the app comes back before five minutes', () => {
    let s = initialLockState(false)
    s = nextLockState(s, 'background', T0, true)
    s = nextLockState(s, 'active', T0 + BIOMETRIC_LOCK_AFTER_MS - 1, true)
    expect(s.locked).toBe(false)
    expect(s.backgroundedAt).toBeNull()
  })

  it('locks when the app comes back after exactly five minutes or more', () => {
    let s = initialLockState(false)
    s = nextLockState(s, 'background', T0, true)
    expect(nextLockState(s, 'active', T0 + BIOMETRIC_LOCK_AFTER_MS, true).locked).toBe(true)
    expect(nextLockState(s, 'active', T0 + 3 * BIOMETRIC_LOCK_AFTER_MS, true).locked).toBe(true)
  })

  it('ignores inactive, which is no time away from the app', () => {
    let s = initialLockState(false)
    s = nextLockState(s, 'inactive', T0, true)
    expect(s.backgroundedAt).toBeNull()
    s = nextLockState(s, 'background', T0 + 1, true)
    s = nextLockState(s, 'inactive', T0 + 2, true)
    expect(s.backgroundedAt).toBe(T0 + 1)
  })

  it('keeps the first background time through repeated background events', () => {
    let s = nextLockState(initialLockState(false), 'background', T0, true)
    s = nextLockState(s, 'background', T0 + BIOMETRIC_LOCK_AFTER_MS, true)
    expect(nextLockState(s, 'active', T0 + BIOMETRIC_LOCK_AFTER_MS, true).locked).toBe(true)
  })

  it('stays locked until unlocked, even after a quick return', () => {
    let s = initialLockState(true)
    s = nextLockState(s, 'active', T0, true)
    expect(s.locked).toBe(true)
    expect(unlocked(s).locked).toBe(false)
  })

  it('never locks, and drops a lock, while the setting is off', () => {
    let s = nextLockState(initialLockState(false), 'background', T0, false)
    s = nextLockState(s, 'active', T0 + 10 * BIOMETRIC_LOCK_AFTER_MS, false)
    expect(s.locked).toBe(false)
    expect(nextLockState(initialLockState(true), 'active', T0, false).locked).toBe(false)
  })
})
