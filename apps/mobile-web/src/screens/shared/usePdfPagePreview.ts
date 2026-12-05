import { useCallback, useEffect, useState } from 'react'
import type { PdfEngine } from '../../lib/native/pdfEngine/pdfEngine'

export type PdfPagePreviewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly image: string; readonly page: number; readonly pages: number; readonly aspect: number }

export interface PdfPagePreview {
  readonly state: PdfPagePreviewState
  readonly goTo: (page: number) => void
  readonly retry: () => void
}

/**
 * One PDF, page by page, in the app's PDF engine: the page is drawn to fill `width` points at the density of the
 * screen. The document is closed when the preview goes away.
 */
export function usePdfPagePreview(engine: PdfEngine, bytes: Uint8Array, width: number, density: number): PdfPagePreview {
  const [doc, setDoc] = useState<{ readonly id: string; readonly pages: number } | null>(null)
  const [page, setPage] = useState(1)
  const [shown, setShown] = useState<{ readonly image: string; readonly aspect: number; readonly page: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    let opened: string | null = null
    setFailed(false)
    setDoc(null)
    setShown(null)
    setPage(1)
    engine
      .open(bytes)
      .then(({ docId, numPages }) => {
        opened = docId
        if (cancelled) void engine.close(docId)
        else setDoc({ id: docId, pages: numPages })
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
      if (opened !== null) void engine.close(opened)
    }
  }, [engine, bytes, attempt])

  useEffect(() => {
    if (doc === null || width <= 0) return
    let cancelled = false
    void (async () => {
      try {
        const info = await engine.page(doc.id, page)
        const image = await engine.render(doc.id, page, (width / info.width) * density)
        if (!cancelled) setShown({ image, aspect: info.height / info.width, page })
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [engine, doc, page, width, density])

  const goTo = useCallback((next: number) => setPage(Math.min(Math.max(1, next), doc?.pages ?? 1)), [doc])
  const state: PdfPagePreviewState = failed ? { status: 'error' } : doc === null || shown === null ? { status: 'loading' } : { status: 'ready', image: shown.image, page: shown.page, pages: doc.pages, aspect: shown.aspect }
  return { state, goTo, retry: () => setAttempt((n) => n + 1) }
}
