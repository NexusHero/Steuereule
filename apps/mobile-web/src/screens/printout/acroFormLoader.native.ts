import { ApiError, getApiClientBaseUrl } from '@steuereule/api-client'
import { apiFetch } from '../../net/apiFetch'
import { pdfEngine } from '../../lib/native/pdfEngine/pdfEngine'
import { createEngineLoader } from './acroFormEngineLoader'

/** The app reads the template with its PDF engine (a web view with pdf.js): there is no canvas to draw on. */
export const DEFAULT_ACRO_FORM_LOADER = createEngineLoader(pdfEngine, async (year, formular) => {
  const res = await apiFetch(`${getApiClientBaseUrl()}/v1/steuerjahre/${year}/ausdruck/vorlage/${formular}`, { credentials: 'include' })
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null), res.headers)
  return new Uint8Array(await res.arrayBuffer())
})
