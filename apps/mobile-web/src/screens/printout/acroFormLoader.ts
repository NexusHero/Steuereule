import { ApiError, getApiClientBaseUrl } from '@steuereule/api-client'
import { apiFetch } from '../../net/apiFetch'
import type { AcroFormPdfLoader, PdfDocumentProxy } from './useAcroFormTemplate'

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

