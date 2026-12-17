import { useEffect, useState, type RefObject } from 'react'
import { PixelRatio, Platform, type ViewInstance } from 'react-native'
import type { AcroAnnotationBox, PdfDocumentProxy, PdfPageProxy } from './useAcroFormTemplate'

export interface PdfPageSize {
  readonly width: number
  readonly height: number
}

/** A4 portrait in PDF points: the frame before the first page is known. */
const A4: PdfPageSize = { width: 595, height: 842 }

export interface PdfPageState {
  /** The page within the document's range that is shown. */
  readonly pageNumber: number
  readonly numPages: number
  readonly pageSize: PdfPageSize
  /** The form fields of the page that have a name and a rectangle. */
  readonly annotations: readonly AcroAnnotationBox[]
  /** True while the page is opened or drawn. */
  readonly rendering: boolean
  /** The page drawn by the app's PDF engine (an image address); null on the web, which draws into the canvas host. */
  readonly image: string | null
  readonly error: unknown
  /** Opens and draws the page again after a failure. */
  readonly retry: () => void
}

export const clampPage = (pageNumber: number, numPages: number): number => Math.min(Math.max(1, pageNumber), numPages)

const isJsdom = (): boolean => typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent ?? '')

/**
 * Opens one page of a parsed template and draws it into a canvas inside `canvasHost` (web only). Opening the
 * page (its size and form fields) depends on the document and the page; drawing depends on the zoom too, so a
 * zoom change only redraws. The document itself comes from the caller and is never loaded here.
 */
export function usePdfPage(
  doc: PdfDocumentProxy | undefined,
  requestedPage: number,
  zoom: number,
  canvasHost: RefObject<ViewInstance | null>,
): PdfPageState {
  const numPages = doc?.numPages ?? 1
  const pageNumber = clampPage(requestedPage, numPages)
  const [page, setPage] = useState<PdfPageProxy | null>(null)
  const [pageSize, setPageSize] = useState<PdfPageSize>(A4)
  const [annotations, setAnnotations] = useState<readonly AcroAnnotationBox[]>([])
  const [opening, setOpening] = useState(false)
  const [drawing, setDrawing] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const [image, setImage] = useState<string | null>(null)

  useEffect(() => {
    setAnnotations([])
    setPageSize(A4)
    setOpening(Boolean(doc))
    setDrawing(false)
    setError(null)
    setPage(null)
    setImage(null)
    if (!doc) return
    let cancelled = false
    void (async () => {
      try {
        const opened = await doc.getPage(pageNumber)
        if (cancelled) return
        const base = opened.getViewport({ scale: 1 })
        setPageSize({ width: base.width, height: base.height })
        const raw = await opened.getAnnotations()
        if (cancelled) return
        setAnnotations(raw.filter((a) => typeof a.fieldName === 'string' && a.fieldName.length > 0 && Array.isArray(a.rect)))
        setPage(opened)
      } catch (err: unknown) {
        if (!cancelled) setError(err ?? new Error('page'))
      } finally {
        if (!cancelled) setOpening(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [doc, pageNumber, attempt])

  // The app has no canvas: its engine draws the page into an image, at the density of the screen.
  useEffect(() => {
    if (!page?.renderToImage) return
    let cancelled = false
    setDrawing(true)
    page
      .renderToImage(zoom * Math.min(PixelRatio.get(), 3))
      .then((drawn) => {
        if (!cancelled) setImage(drawn)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err ?? new Error('render'))
      })
      .finally(() => {
        if (!cancelled) setDrawing(false)
      })
    return () => {
      cancelled = true
    }
  }, [page, zoom])

  useEffect(() => {
    if (!page || page.renderToImage || Platform.OS !== 'web' || typeof document === 'undefined' || !canvasHost.current) return
    const host = canvasHost.current as unknown as HTMLElement
    if (typeof host.querySelector !== 'function') return
    let canvas = host.querySelector('canvas')
    if (!canvas) {
      canvas = document.createElement('canvas')
      host.innerHTML = ''
      host.appendChild(canvas)
    }
    const base = page.getViewport({ scale: 1 })
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2, 3)
    const viewport = page.getViewport({ scale: zoom * dpr })
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    canvas.style.width = `${Math.floor(base.width * zoom)}px`
    canvas.style.height = `${Math.floor(base.height * zoom)}px`
    canvas.style.display = 'block'
    // jsdom has no 2D context; the geometry above is all a test can see.
    const ctx = isJsdom() ? null : canvas.getContext('2d')
    if (!ctx) return
    let cancelled = false
    setDrawing(true)
    const task = page.render({ canvasContext: ctx, viewport })
    task.promise
      .catch((err: unknown) => {
        // A render cancelled for a newer one is not a failure.
        if (!cancelled) setError(err ?? new Error('render'))
      })
      .finally(() => {
        if (!cancelled) setDrawing(false)
      })
    return () => {
      cancelled = true
      task.cancel?.()
      setDrawing(false)
    }
  }, [page, zoom, canvasHost])

  return {
    pageNumber,
    numPages,
    pageSize,
    annotations,
    rendering: opening || drawing,
    image,
    error,
    retry: () => setAttempt((n) => n + 1),
  }
}
