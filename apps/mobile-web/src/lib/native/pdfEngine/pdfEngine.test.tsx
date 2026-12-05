import { describe, expect, it, vi } from 'vitest'
import { PdfEngineUnavailableError, bytesToBase64, createPdfEngine } from './pdfEngine'

function setup() {
  const sent: Record<string, unknown>[] = []
  const hub = createPdfEngine({ readyTimeoutMs: 50 })
  hub.connect({ send: (json) => sent.push(JSON.parse(json) as Record<string, unknown>) })
  return { hub, sent }
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('bytesToBase64', () => {
  it('encodes small and large inputs the same way a plain btoa would', () => {
    expect(bytesToBase64(new Uint8Array([72, 105]))).toBe('SGk=')
    const big = new Uint8Array(100_000).map((_, i) => i % 251)
    expect(bytesToBase64(big)).toBe(btoa(Array.from(big, (b) => String.fromCharCode(b)).join('')))
  })
})

describe('the PDF engine bridge', () => {
  it('holds a request until the page says it is ready, then matches the reply by id', async () => {
    const { hub, sent } = setup()
    const opened = hub.open(new Uint8Array([1, 2, 3]))
    await flush()
    expect(sent).toEqual([])
    hub.receive(JSON.stringify({ type: 'ready' }))
    await flush()
    expect(sent).toEqual([{ type: 'open', data: 'AQID', id: 1 }])
    hub.receive(JSON.stringify({ id: 1, ok: true, result: { docId: 'd1', numPages: 3 } }))
    expect(await opened).toEqual({ docId: 'd1', numPages: 3 })
  })

  it('answers concurrent requests each with its own reply, whatever order they come back in', async () => {
    const { hub } = setup()
    hub.receive(JSON.stringify({ type: 'ready' }))
    const first = hub.page('d1', 1)
    const second = hub.page('d1', 2)
    await flush()
    hub.receive(JSON.stringify({ id: 2, ok: true, result: { width: 2, height: 2, annotations: [] } }))
    hub.receive(JSON.stringify({ id: 1, ok: true, result: { width: 1, height: 1, annotations: [] } }))
    expect((await first).width).toBe(1)
    expect((await second).width).toBe(2)
  })

  it('returns the rendered page as its data address', async () => {
    const { hub } = setup()
    hub.receive(JSON.stringify({ type: 'ready' }))
    const drawn = hub.render('d1', 1, 1.5)
    await flush()
    hub.receive(JSON.stringify({ id: 1, ok: true, result: { uri: 'data:image/png;base64,AAAA' } }))
    expect(await drawn).toBe('data:image/png;base64,AAAA')
  })

  it('rejects with the engine message when the page refuses a request', async () => {
    const { hub } = setup()
    hub.receive(JSON.stringify({ type: 'ready' }))
    const text = hub.text('d1', 12)
    await flush()
    hub.receive(JSON.stringify({ id: 1, ok: false, error: 'unknown document' }))
    await expect(text).rejects.toThrow('unknown document')
  })

  it('fails with a message of its own when the page never comes up', async () => {
    const { hub } = setup()
    await expect(hub.open(new Uint8Array())).rejects.toBeInstanceOf(PdfEngineUnavailableError)
  })

  it('fails every waiting and every running request when the page reports it cannot start', async () => {
    const { hub } = setup()
    const waiting = hub.page('d1', 1)
    hub.receive(JSON.stringify({ type: 'fatal', error: 'no module support' }))
    await expect(waiting).rejects.toThrow('no module support')
    await expect(hub.page('d1', 1)).rejects.toThrow('no module support')
  })

  it('fails running requests when the web view goes away', async () => {
    const { hub } = setup()
    hub.receive(JSON.stringify({ type: 'ready' }))
    const running = hub.page('d1', 1)
    await flush()
    hub.disconnect()
    await expect(running).rejects.toBeInstanceOf(PdfEngineUnavailableError)
  })

  it('ignores a message it cannot read and a reply nobody waits for', () => {
    const { hub } = setup()
    expect(() => hub.receive('not json')).not.toThrow()
    expect(() => hub.receive(JSON.stringify({ id: 99, ok: true }))).not.toThrow()
  })

  it('closing a document never throws', async () => {
    const { hub } = setup()
    hub.receive(JSON.stringify({ type: 'ready' }))
    const closed = hub.close('d1')
    await flush()
    hub.receive(JSON.stringify({ id: 1, ok: false, error: 'gone' }))
    await expect(closed).resolves.toBeUndefined()
    vi.restoreAllMocks()
  })
})
