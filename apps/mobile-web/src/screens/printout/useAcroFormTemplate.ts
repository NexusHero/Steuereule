import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { ApiError, getApiClientBaseUrl } from '@steuereule/api-client'
import { apiFetch } from '../../net/apiFetch'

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
}

export interface PdfDocumentProxy {
  readonly numPages: number
  getPage(pageNumber: number): Promise<PdfPageProxy>
}

/** Loads the empty official template of one Vordruck as a parsed PDF document. A seam for tests. */
export interface AcroFormPdfLoader {
  loadTemplate(year: number, formular: string): Promise<PdfDocumentProxy>
}

/**
 * The template endpoint answers with PDF bytes and is not part of the generated client (orval types only
 * the JSON endpoints), so its path is spelled out here, once.
 */
function templateUrl(year: number, formular: string): string {
  return `${getApiClientBaseUrl()}/v1/steuerjahre/${year}/ausdruck/vorlage/${formular}`
}

async function defaultLoadPdfTemplate(year: number, formular: string): Promise<PdfDocumentProxy> {
  const res = await apiFetch(templateUrl(year, formular), { credentials: 'include' })
  if (!res.ok) {
    // NC-12: a refusal is an ApiError, said in the shared wording, never „HTTP 404“.
    throw new ApiError(res.status, await res.json().catch(() => null), res.headers)
  }
  const bytes = new Uint8Array(await res.arrayBuffer())
  const workerMod = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = workerMod
  const pdfMod = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
  const loadingTask = pdfMod.getDocument({
    data: bytes,
    disableAutoFetch: true,
    isEvalSupported: false,
  })
  return (await loadingTask.promise) as PdfDocumentProxy
}

export const DEFAULT_ACRO_FORM_LOADER: AcroFormPdfLoader = {
  loadTemplate: defaultLoadPdfTemplate,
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
