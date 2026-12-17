import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ViewInstance } from 'react-native'
import type { PdfDocumentProxy, PdfPageProxy, AcroAnnotationBox } from './useAcroFormTemplate'
import { usePdfPage } from './usePdfPage'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function page(over: Partial<PdfPageProxy> = {}): PdfPageProxy {
  return {
    getViewport: ({ scale }) => ({ width: 400 * scale, height: 600 * scale, convertToViewportRectangle: rect => rect }),
    getAnnotations: async () => [{ fieldName: 'tax', rect: [0, 0, 100, 25] }],
    render: () => ({ promise: Promise.resolve() }),
    ...over,
  }
}
function view(getPage: PdfDocumentProxy['getPage'], host: object | null = null) {
  const doc = { numPages: 3, getPage }
  const ref = { current: host as ViewInstance | null }
  return renderHook(({ n, zoom, active }) => usePdfPage(active ? doc : undefined, n, zoom, ref),
    { initialProps: { n: 1, zoom: 1, active: true } })
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('ignores a superseded page and stale annotations, then clears the old form when the template is removed', async () => {
  const slow = deferred<PdfPageProxy>()
  const annotations = deferred<AcroAnnotationBox[]>()
  const second = page({ getAnnotations: vi.fn(() => annotations.promise) })
  const { result, rerender } = view(n => n === 1 ? slow.promise : Promise.resolve(n === 2 ? second : page()))
  rerender({ n: 2, zoom: 1, active: true })
  await waitFor(() => expect(second.getAnnotations).toHaveBeenCalledOnce())
  rerender({ n: 9, zoom: 1, active: true })
  await waitFor(() => expect(result.current.annotations).toHaveLength(1))
  await act(async () => { slow.resolve(page()); annotations.resolve([]) })
  expect(result.current.annotations[0]?.fieldName).toBe('tax')
  expect(result.current.pageNumber).toBe(3)
  rerender({ n: 1, zoom: 1, active: false })
  expect(result.current.annotations).toEqual([])
  expect(result.current.pageSize).toEqual({ width: 595, height: 842 })
  expect(result.current.rendering).toBe(false)
})

it('recovers after a missing page and a failed native draw, without showing the previous page', async () => {
  const draw = vi.fn().mockRejectedValueOnce(null).mockResolvedValue('image')
  const read = vi.fn().mockRejectedValueOnce(null).mockResolvedValue(page({ renderToImage: draw }))
  const { result } = view(read)
  await waitFor(() => expect(result.current.error).toEqual(new Error('page')))
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.error).toEqual(new Error('render')))
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.image).toBe('image'))
  expect(result.current.error).toBeNull()
})

it('does not stick in the loading state when an unfinished native draw is replaced by a failed page', async () => {
  const slow = deferred<string>()
  const renderToImage = vi.fn(() => slow.promise)
  const { result, rerender } = view(async n => {
    if (n === 2) throw new Error('offline')
    return page({ renderToImage })
  })
  await waitFor(() => expect(renderToImage).toHaveBeenCalledOnce())
  rerender({ n: 2, zoom: 1, active: true })
  await waitFor(() => expect(result.current.error).toEqual(new Error('offline')))
  await act(async () => slow.resolve('old image'))
  expect(result.current.rendering).toBe(false)
  expect(result.current.annotations).toEqual([])
  expect(result.current.image).toBeNull()
})

it('cancels a web draw on zoom, ignores its error and reports a failure on the current render', async () => {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Browser')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
  vi.stubGlobal('devicePixelRatio', 0)
  const cancel = vi.fn()
  const slow = deferred<void>()
  const render = vi.fn().mockReturnValueOnce({ promise: slow.promise, cancel }).mockImplementation(() => ({ promise: Promise.reject(null) }))
  const host = document.createElement('div')
  const { result, rerender } = view(async () => page({ render }), host)
  await waitFor(() => expect(render).toHaveBeenCalledOnce())
  expect(host.querySelector('canvas')?.width).toBe(800)
  rerender({ n: 1, zoom: 2, active: true })
  expect(cancel).toHaveBeenCalledOnce()
  await act(async () => slow.reject(new Error('obsolete')))
  await waitFor(() => expect(result.current.error).toEqual(new Error('render')))
  expect(host.querySelectorAll('canvas')).toHaveLength(1)
  expect(result.current.rendering).toBe(false)
})
