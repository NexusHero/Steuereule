// A stored PDF in the app: opened in the PDF engine, drawn page by page at the width the screen gives it.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { usePdfPagePreview } from './usePdfPagePreview'
import type { PdfEngine } from '../../lib/native/pdfEngine/pdfEngine'

function fakeEngine(overrides: Partial<PdfEngine> = {}) {
  const engine = {
    open: vi.fn(async () => ({ docId: 'd1', numPages: 3 })),
    page: vi.fn(async () => ({ width: 500, height: 1000, annotations: [] })),
    render: vi.fn(async (_d: string, page: number, scale: number) => `data:image/png;base64,P${page}x${scale}`),
    text: vi.fn(),
    close: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as PdfEngine & { open: ReturnType<typeof vi.fn>; render: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }
  return engine
}
const BYTES = new Uint8Array([1])

describe('usePdfPagePreview', () => {
  it('shows the first page drawn to the width of the screen at its density', async () => {
    const engine = fakeEngine()
    const { result } = renderHook(() => usePdfPagePreview(engine, BYTES, 250, 2))
    expect(result.current.state.status).toBe('loading')
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    expect(result.current.state).toEqual({ status: 'ready', image: 'data:image/png;base64,P1x1', page: 1, pages: 3, aspect: 2 })
    expect(engine.render).toHaveBeenCalledWith('d1', 1, 1)
  })

  it('turns to another page and stays within the document', async () => {
    const engine = fakeEngine()
    const { result } = renderHook(() => usePdfPagePreview(engine, BYTES, 500, 1))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    act(() => result.current.goTo(3))
    await waitFor(() => expect(result.current.state).toMatchObject({ page: 3 }))
    act(() => result.current.goTo(9))
    await waitFor(() => expect(engine.render).toHaveBeenLastCalledWith('d1', 3, 1))
    act(() => result.current.goTo(-4))
    await waitFor(() => expect(result.current.state).toMatchObject({ page: 1 }))
  })

  it('waits for a width before it draws anything', async () => {
    const engine = fakeEngine()
    const { result } = renderHook(() => usePdfPagePreview(engine, BYTES, 0, 1))
    await waitFor(() => expect(engine.open).toHaveBeenCalled())
    expect(engine.render).not.toHaveBeenCalled()
    expect(result.current.state.status).toBe('loading')
  })

  it('says it failed when the document cannot be opened, and opens again on retry', async () => {
    const engine = fakeEngine()
    engine.open.mockRejectedValueOnce(new Error('broken'))
    const { result } = renderHook(() => usePdfPagePreview(engine, BYTES, 300, 1))
    await waitFor(() => expect(result.current.state.status).toBe('error'))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
  })

  it('says it failed when a page cannot be drawn', async () => {
    const engine = fakeEngine({ render: vi.fn(async () => Promise.reject(new Error('no canvas'))) as never })
    const { result } = renderHook(() => usePdfPagePreview(engine, BYTES, 300, 1))
    await waitFor(() => expect(result.current.state.status).toBe('error'))
  })

  it('closes the document when the preview is left', async () => {
    const engine = fakeEngine()
    const { result, unmount } = renderHook(() => usePdfPagePreview(engine, BYTES, 300, 1))
    await waitFor(() => expect(result.current.state.status).toBe('ready'))
    unmount()
    expect(engine.close).toHaveBeenCalledWith('d1')
  })
})
