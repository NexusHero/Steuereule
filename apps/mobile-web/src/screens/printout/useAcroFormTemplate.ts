import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { DEFAULT_ACRO_FORM_LOADER } from './acroFormLoader'

/** One form field of a template page, in PDF user space. */
export interface AcroAnnotationBox {
  readonly fieldName: string
  readonly rect: readonly [number, number, number, number]
  readonly textAlignment?: number | undefined
}

export interface PdfPageViewport {
  readonly width: number
  readonly height: number
  convertToViewportRectangle(rect: readonly [number, number, number, number]): readonly [number, number, number, number]
}

export interface PdfRenderTask {
  readonly promise: Promise<void>
  /** pdf.js stops a render that is no longer wanted; a canvas takes one render at a time. */
  cancel?(): void
}

export interface PdfPageProxy {
  getViewport(params: { readonly scale: number }): PdfPageViewport
  render(params: { readonly canvasContext: CanvasRenderingContext2D; readonly viewport: PdfPageViewport }): PdfRenderTask
  getAnnotations(): Promise<readonly AcroAnnotationBox[]>
  /** The app has no canvas: its PDF engine draws the page and hands back an image address (PNG) of it at `scale`. */
  renderToImage?(scale: number): Promise<string>
}

export interface PdfDocumentProxy {
  readonly numPages: number
  getPage(pageNumber: number): Promise<PdfPageProxy>
}

/** Loads the empty official template of one Vordruck as a parsed PDF document. A seam for tests. */
export interface AcroFormPdfLoader {
  loadTemplate(year: number, formular: string): Promise<PdfDocumentProxy>
}

export const acroFormTemplateQueryKey = (year: number, formular: string) => ['acro-form-template', year, formular] as const

/**
 * The template of one Vordruck for one year, downloaded and parsed once and then kept in the query cache:
 * turning a page or changing the zoom renders from the cached document. The template is fixed per year
 * and form, so it never goes stale. A failure is shown at once with its own retry button, so it is not
 * retried in the background; `networkMode: 'always'` makes an offline load fail visibly instead of waiting.
 * The key carries no loader: an app has one loader, a test renders with a client of its own.
 */
export function useAcroFormTemplate(year: number, formular: string, loader: AcroFormPdfLoader): UseQueryResult<PdfDocumentProxy> {
  return useQuery({
    queryKey: acroFormTemplateQueryKey(year, formular),
    queryFn: async () => {
      try {
        return await loader.loadTemplate(year, formular)
      } catch (error: unknown) {
        throw error ?? new Error('template')
      }
    },
    staleTime: Infinity,
    retry: false,
    networkMode: 'always',
    structuralSharing: false,
  })
}

export { DEFAULT_ACRO_FORM_LOADER }
