// The service worker of the web push (ADR-0118 amendment 2026-12-04), loaded the way the browser does: as a script
// with a `self` of its own. A push shows its neutral text; a click leads to a path on this origin only.
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Listener = (event: Record<string, unknown>) => void

const ORIGIN = 'https://app.example.test'

async function loadWorker() {
  const listeners = new Map<string, Listener>()
  const self = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => undefined), matchAll: vi.fn(), openWindow: vi.fn(async () => null) },
    registration: { showNotification: vi.fn(async () => undefined) },
    location: { origin: ORIGIN },
  }
  vi.stubGlobal('self', self)
  vi.resetModules()
  // @ts-expect-error the worker is a plain script outside the TypeScript project
  await import('../public/push-sw.js')
  return { listeners, self }
}

const pushOf = (payload: unknown, raw = false) => {
  const waits: Promise<unknown>[] = []
  return {
    waits,
    event: { data: payload === undefined ? null : { json: () => (raw ? JSON.parse(payload as string) : payload) }, waitUntil: (p: Promise<unknown>) => waits.push(p) },
  }
}

let worker: Awaited<ReturnType<typeof loadWorker>>
beforeEach(async () => {
  worker = await loadWorker()
})

describe('push service worker', () => {
  it('takes over at once on install and activate', async () => {
    worker.listeners.get('install')!({})
    expect(worker.self.skipWaiting).toHaveBeenCalled()
    const waits: Promise<unknown>[] = []
    worker.listeners.get('activate')!({ waitUntil: (p: Promise<unknown>) => waits.push(p) })
    await Promise.all(waits)
    expect(worker.self.clients.claim).toHaveBeenCalled()
  })

  it('shows the title, the body and the link it was sent', async () => {
    const { event, waits } = pushOf({ title: 'Frist', body: 'Etwas steht an.', url: '/app/profil' })
    worker.listeners.get('push')!(event)
    await Promise.all(waits)
    expect(worker.self.registration.showNotification).toHaveBeenCalledWith('Frist', { body: 'Etwas steht an.', data: { url: '/app/profil' }, tag: 'steuereule-reminder' })
  })

  it('falls back to a neutral notification for an empty, broken or foreign message', async () => {
    for (const payload of [undefined, '{broken', { title: '', body: 5, url: '//evil.example' }, { url: 'https://evil.example' }, { url: '/\\evil.example' }, { url: '/\\/evil.example' }, { url: 'javascript:alert(1)' }]) {
      worker.self.registration.showNotification.mockClear()
      const { event, waits } = pushOf(payload, typeof payload === 'string')
      worker.listeners.get('push')!(event)
      await Promise.all(waits)
      expect(worker.self.registration.showNotification).toHaveBeenCalledWith('SteuerEule', { body: '', data: { url: '/' }, tag: 'steuereule-reminder' })
    }
  })

  const click = (url?: string) => {
    const waits: Promise<unknown>[] = []
    const close = vi.fn()
    worker.listeners.get('notificationclick')!({ notification: { close, data: url === undefined ? undefined : { url } }, waitUntil: (p: Promise<unknown>) => waits.push(p) })
    return { close, done: Promise.all(waits) }
  }

  it('never leads a click off this origin, even for a link an older worker let through', async () => {
    worker.self.clients.matchAll.mockResolvedValue([])
    for (const url of ['/\\evil.example', '//evil.example/x', 'https://evil.example/']) {
      worker.self.clients.openWindow.mockClear()
      await click(url).done
      expect(worker.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`)
    }
  })

  it('opens a window on the link when no window of this origin is open', async () => {
    worker.self.clients.matchAll.mockResolvedValue([{ url: 'https://other.example/' }])
    const { close, done } = click('/app/profil')
    await done
    expect(close).toHaveBeenCalled()
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/app/profil`)
  })

  it('leads an open window of this origin to the link and focuses it', async () => {
    const focus = vi.fn(async () => undefined)
    const navigated = { focus }
    const navigate = vi.fn(async () => navigated)
    worker.self.clients.matchAll.mockResolvedValue([{ url: `${ORIGIN}/app`, navigate, focus: vi.fn() }])
    await click('/app/profil').done
    expect(navigate).toHaveBeenCalledWith(`${ORIGIN}/app/profil`)
    expect(focus).toHaveBeenCalled()
  })

  it('focuses the open window itself when navigating gives nothing back, and goes to the start page without a link', async () => {
    const focus = vi.fn(async () => undefined)
    worker.self.clients.matchAll.mockResolvedValue([{ url: `${ORIGIN}/app`, navigate: async () => null, focus }])
    await click().done
    expect(focus).toHaveBeenCalled()
    worker.self.clients.matchAll.mockResolvedValue([])
    await click().done
    expect(worker.self.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/`)
  })
})
