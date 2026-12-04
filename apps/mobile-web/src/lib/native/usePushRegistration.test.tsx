import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { usePushRegistration } from './usePushRegistration'
import type { PushDeviceManager } from './pushDevices'

function fixtures() {
  const manager: PushDeviceManager = {
    register: vi.fn(async () => 'registered' as const),
    unregister: vi.fn(async () => undefined),
    replaceToken: vi.fn(async () => undefined),
  }
  const stopToken = vi.fn()
  const stopOpen = vi.fn()
  let tokenListener: (t: string) => void = () => undefined
  let openListener: (u: string) => void = () => undefined
  const system = {
    onTokenChange: vi.fn((l: (t: string) => void) => ((tokenListener = l), stopToken)),
    onNotificationOpened: vi.fn((l: (u: string) => void) => ((openListener = l), stopOpen)),
  }
  return { manager, system, stopToken, stopOpen, token: (t: string) => tokenListener(t), open: (u: string) => openListener(u) }
}

describe('usePushRegistration', () => {
  it('registers silently and listens while signed in', () => {
    const f = fixtures()
    const openUrl = vi.fn()
    renderHook(() => usePushRegistration(true, f.manager, f.system, openUrl))
    expect(f.manager.register).toHaveBeenCalledWith({ prompt: false })
    f.token('new-token')
    expect(f.manager.replaceToken).toHaveBeenCalledWith('new-token')
    f.open('steuereule://app/steuerjahr/2025/abgabe')
    expect(openUrl).toHaveBeenCalledWith('steuereule://app/steuerjahr/2025/abgabe')
  })

  it('does nothing while signed out and stops listening on sign-out', () => {
    const f = fixtures()
    const { rerender } = renderHook(({ on }) => usePushRegistration(on, f.manager, f.system, () => undefined), { initialProps: { on: false } })
    expect(f.manager.register).not.toHaveBeenCalled()
    rerender({ on: true })
    rerender({ on: false })
    expect(f.stopToken).toHaveBeenCalled()
    expect(f.stopOpen).toHaveBeenCalled()
  })

  it('survives a failing registration', async () => {
    const f = fixtures()
    ;(f.manager as { register: unknown }).register = vi.fn(async () => Promise.reject(new Error('offline')))
    expect(() => renderHook(() => usePushRegistration(true, f.manager, f.system, () => undefined))).not.toThrow()
  })
})
