// ADR-0118 amendment 2026-12-04: the server binds a web push subscription to the session that registered it. A new
// session of a signed-in browser registers the subscription again, as the native app does with its device token.
import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { hasWebPushConsent, useWebPushRestore } from './WebPushSessionEffects'
import type { WebPushManager } from './webPush'

function managerOf(): WebPushManager & { restore: ReturnType<typeof vi.fn> } {
  return { subscribe: vi.fn(), unsubscribe: vi.fn(), restore: vi.fn(async () => true) }
}

describe('useWebPushRestore', () => {
  it('restores the subscription once a session is signed in, and again after the next sign-in', () => {
    const manager = managerOf()
    const hasConsent = vi.fn(async () => true)
    const hook = renderHook(({ signedIn }) => useWebPushRestore(signedIn, manager, hasConsent), { initialProps: { signedIn: false } })
    expect(manager.restore).not.toHaveBeenCalled()
    hook.rerender({ signedIn: true })
    expect(manager.restore).toHaveBeenCalledWith(hasConsent)
    hook.rerender({ signedIn: false })
    hook.rerender({ signedIn: true })
    expect(manager.restore).toHaveBeenCalledTimes(2)
  })
})

describe('hasWebPushConsent', () => {
  const settings = (rows: readonly { kind: string; channel: string; enabled: boolean }[]) =>
    server.use(http.get('*/v1/erinnerungen', () => HttpResponse.json({ settings: rows })))

  it('is on when any reminder has web push switched on, and off otherwise', async () => {
    settings([{ kind: 'filing-deadline', channel: 'email', enabled: true }, { kind: 'filing-deadline', channel: 'web-push', enabled: true }])
    expect(await hasWebPushConsent()).toBe(true)
    settings([{ kind: 'filing-deadline', channel: 'email', enabled: true }, { kind: 'filing-deadline', channel: 'web-push', enabled: false }])
    expect(await hasWebPushConsent()).toBe(false)
  })
})
