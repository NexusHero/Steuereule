import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { BIOMETRIC_LOCK_AFTER_MS, type AppStateName } from './biometricLock'
import { useBiometricLock } from './useBiometricLock'

function setup(enabled: boolean) {
  const flags = { enabled, now: 1_000 }
  let emit: (s: AppStateName) => void = () => undefined
  const appState = { subscribe: (l: (s: AppStateName) => void) => ((emit = l), () => undefined) }
  const hook = renderHook(() => useBiometricLock({ appState, isEnabled: () => flags.enabled, now: () => flags.now }))
  return { flags, hook, emit: (s: AppStateName) => act(() => emit(s)) }
}

describe('useBiometricLock', () => {
  it('locks after five minutes in the background and unlocks on request', () => {
    const { flags, hook, emit } = setup(true)
    expect(hook.result.current.locked).toBe(true) // cold start
    act(() => hook.result.current.unlock())
    expect(hook.result.current.locked).toBe(false)
    emit('background')
    flags.now += BIOMETRIC_LOCK_AFTER_MS
    emit('active')
    expect(hook.result.current.locked).toBe(true)
  })

  it('does not lock for a short absence', () => {
    const { flags, hook, emit } = setup(true)
    act(() => hook.result.current.unlock())
    emit('background')
    flags.now += 60_000
    emit('active')
    expect(hook.result.current.locked).toBe(false)
  })

  it('shows no lock once the setting is switched off', () => {
    const { flags, hook, emit } = setup(true)
    flags.enabled = false
    emit('active')
    expect(hook.result.current.locked).toBe(false)
  })
})
