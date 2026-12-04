import { ApiError, getApiClientBaseUrl, NetworkError } from '@steuereule/api-client'
import { apiFetch } from '../../net/apiFetch'

/**
 * A JSON request to an endpoint the generated client does not carry yet (push devices, store purchases),
 * until the orval hooks replace it at integration. It goes through `apiFetch`, so it gets the same base URL, the
 * native fetch (version headers, bearer session) and the app-wide reaction to an expired session as every other
 * call, and it fails the way the generated client does: an `ApiError` for a status of 400 and up, a
 * `NetworkError` when no answer came.
 */
export async function apiJsonRequest<T>(method: 'POST' | 'DELETE' | 'GET', path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await apiFetch(`${getApiClientBaseUrl()}${path}`, {
      method,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      credentials: 'include',
    })
  } catch (error) {
    throw new NetworkError(error)
  }
  const text = response.status === 204 ? '' : await response.text()
  const parsed: unknown = text === '' ? null : safeJson(text)
  if (response.status >= 400) throw new ApiError(response.status, parsed, response.headers)
  return parsed as T
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}
