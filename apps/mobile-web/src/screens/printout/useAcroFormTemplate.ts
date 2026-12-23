import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { DEFAULT_ACRO_FORM_LOADER } from './acroFormLoader'
import type { AcroFormPdfLoader, PdfDocumentProxy } from './pdfTemplate'
export type { AcroAnnotationBox, PdfPageViewport, PdfRenderTask, PdfPageProxy, PdfDocumentProxy, AcroFormPdfLoader } from './pdfTemplate'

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
