// (The blobs are Node's: they read their own bytes, as the app's response blobs do.)
// A stored receipt file in the app: no blob URLs, so an image becomes a data address and a PDF stays bytes.
import { Blob as NodeBlob } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useReceiptFile } from './useReceiptFile.native'

const api = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@steuereule/api-client', () => ({ fetchReceiptFileBlob: api.fetch }))

describe('useReceiptFile (app)', () => {
  it('hands an image over as a data address', async () => {
    api.fetch.mockResolvedValue({ ok: true, blob: new NodeBlob([new Uint8Array([72, 105])], { type: 'image/png' }), mimeType: 'image/png' })
    const { result } = renderHook(() => useReceiptFile('b-1'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current).toMatchObject({ uri: 'data:image/png;base64,SGk=', contentType: 'image/png' })
  })

  it('keeps the bytes of a PDF for the PDF engine', async () => {
    api.fetch.mockResolvedValue({ ok: true, blob: new NodeBlob(['%PDF-1.7'], { type: 'application/pdf' }), mimeType: 'application/pdf' })
    const { result } = renderHook(() => useReceiptFile('b-1'))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.status === 'ready' && result.current.bytes && new TextDecoder().decode(result.current.bytes)).toBe('%PDF-1.7')
  })

  it('says it failed when the API refuses or the request breaks', async () => {
    api.fetch.mockResolvedValue({ ok: false })
    const first = renderHook(() => useReceiptFile('b-1'))
    await waitFor(() => expect(first.result.current.status).toBe('error'))
    api.fetch.mockRejectedValue(new Error('offline'))
    const second = renderHook(() => useReceiptFile('b-2'))
    await waitFor(() => expect(second.result.current.status).toBe('error'))
  })

  it('shows nothing for no receipt', () => {
    const { result } = renderHook(() => useReceiptFile(null))
    expect(result.current.status).toBe('loading')
  })
})
