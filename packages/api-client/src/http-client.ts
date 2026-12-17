export interface ApiClientConfig {
  readonly baseUrl: string
  readonly taxWire?: {
    readonly header: string
    readonly version: string
    requestUrl?(url: string): string
    applies(url: string): boolean
    encode(url: string, value: unknown): unknown
    decode(url: string, value: unknown): unknown
  }
  /**
   * Called with every ApiError before it is thrown, whichever screen or hook made the request — the one
   * place the app can react to a failure no single screen owns, e.g. an expired session (WEB-24).
   */
  readonly onApiError?: ((error: ApiError) => void) | undefined
}

const DEFAULT_CONFIG: ApiClientConfig = { baseUrl: '' }

let config: ApiClientConfig = DEFAULT_CONFIG

export function configureApiClient(next: Partial<ApiClientConfig>): void {
  config = { ...config, ...next }
}

export function resetApiClientConfig(): void {
  resetCaseRevision()
  config = DEFAULT_CONFIG
}

export function getApiClientBaseUrl(): string {
  return config.baseUrl
}

/** One invalid field of a rejected payload, as the API's validation filter reports it. */
export interface ApiFieldError {
  readonly field: string
  readonly message: string
}

/**
 * The server answered with a status >= 400 (WEB-28). Carries what a screen needs to say the right thing:
 * the status, the machine code from the error body (`FRESH_AUTH_REQUIRED`, `ACCOUNT_REQUIRED`, …), the
 * `Retry-After` wait and the per-field validation errors. The body is kept for callers that read `details`.
 */
export class ApiError extends Error {
  override readonly name = 'ApiError'

  constructor(
    readonly status: number,
    readonly body: unknown,
    readonly headers: Headers = new Headers(),
  ) {
    const code = codeOf(body)
    super(`HTTP ${status}${code ? ` ${code}` : ''}`)
  }

  /** The `code` field of the error body, when the API sent one. */
  get code(): string | undefined {
    return codeOf(this.body)
  }

  /** `details` of a DomainError body, e.g. the current value behind a conflict. */
  get details(): Readonly<Record<string, unknown>> | undefined {
    const details = isRecord(this.body) ? this.body['details'] : undefined
    return isRecord(details) ? details : undefined
  }

  /** Seconds to wait before trying again, from `Retry-After` (seconds or an HTTP date). */
  get retryAfterSeconds(): number | undefined {
    return parseRetryAfter(this.headers.get('retry-after'))
  }

  get fieldErrors(): readonly ApiFieldError[] {
    const fields = isRecord(this.body) ? this.body['fields'] : undefined
    if (!Array.isArray(fields)) return []
    return fields.filter(
      (entry): entry is ApiFieldError =>
        isRecord(entry) && typeof entry['field'] === 'string' && typeof entry['message'] === 'string',
    )
  }
}

/** The request never got an answer: offline, DNS, CORS, a dropped connection (WEB-28). */
export class NetworkError extends Error {
  override readonly name = 'NetworkError'

  constructor(cause?: unknown) {
    super('The request did not reach the server.', { cause })
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

export function isNetworkError(error: unknown): error is NetworkError {
  return error instanceof NetworkError
}

/** The status of a failed request, or undefined for a network failure or a non-API error. */
export function apiErrorStatus(error: unknown): number | undefined {
  return isApiError(error) ? error.status : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function codeOf(body: unknown): string | undefined {
  const code = isRecord(body) ? body['code'] : undefined
  return typeof code === 'string' ? code : undefined
}

export function parseRetryAfter(header: string | null, now: number = Date.now()): number | undefined {
  if (header === null) return undefined
  const trimmed = header.trim()
  if (trimmed === '') return undefined
  if (/^\d+$/.test(trimmed)) return Number(trimmed)
  const at = Date.parse(trimmed)
  if (Number.isNaN(at)) return undefined
  return Math.max(0, Math.ceil((at - now) / 1000))
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function parseBody(text: string | null): unknown {
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

// A hung read must not leave the return check spinning. Writes retain their original
// cancellation semantics because a lost acknowledgement is not a failed save.
function checkDeadline(url: string, options: RequestInit) {
  if ((options.method ?? 'GET') !== 'GET' ||
      !/^\/v1\/(?:stammdaten|capabilities|steuerjahre\/\d{4}\/(?:ausdruck\/pruefung|lstb|interview|kopplung|freischaltung|steuerschaetzung))(?:\?|$)/.test(url)) return null
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (options.signal?.aborted) cancel()
  else options.signal?.addEventListener('abort', cancel, { once: true })
  let timedOut = false
  const timeout = setTimeout(() => {
    timedOut = true
    cancel()
  }, 20_000)
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    clear: () => {
      clearTimeout(timeout)
      options.signal?.removeEventListener('abort', cancel)
    },
  }
}

const NO_BODY_STATUSES = new Set([204, 205, 304])

/**
 * The orval mutator. A 2xx resolves with `{ data, status, headers }`; every status >= 400 rejects with an
 * ApiError and a failed transport with a NetworkError, so no screen can read an error body as "no data yet".
 * An aborted request rethrows the AbortError unchanged (React Query cancels with it).
 */
export const httpClient = async <T>(url: string, options: RequestInit = {}): Promise<T> => {
  const wire = config.taxWire?.applies(url) ? config.taxWire : undefined
  if (wire) {
    url = wire.requestUrl?.(url) ?? url
    const headers = new Headers(options.headers)
    headers.set(wire.header, wire.version)
    options = { ...options, headers }
    if (typeof options.body === 'string' && options.body && headers.get('content-type')?.includes('application/json')) {
      options.body = JSON.stringify(wire.encode(url, JSON.parse(options.body)))
    }
  }
  let response: Response
  const deadline = checkDeadline(url, options)
  let bodyText: string | null
  try {
    const active = session
    response = await active.send(url, {
      ...options,
      ...(deadline ? { signal: deadline.signal } : {}),
      credentials: 'include',
    })
    if (response.status === 428) active.requireUpdate()
    bodyText = NO_BODY_STATUSES.has(response.status) ? null : await response.text()
  } catch (error) {
    if (!deadline?.timedOut() && isAbort(error)) throw error
    throw new NetworkError(error)
  } finally {
    deadline?.clear()
  }

  if (response.status >= 400) {
    const error = new ApiError(response.status, parseBody(bodyText), response.headers)
    config.onApiError?.(error)
    throw error
  }

  const data: unknown = bodyText ? JSON.parse(bodyText) : null
  const decoded = wire && response.headers.get(wire.header) === wire.version ? wire.decode(url, data) : data
  return { data: decoded, status: response.status, headers: response.headers } as T
}

export default httpClient

const header = 'x-case-revision'

const listeners = new Set<() => void>()

export function onCaseConflict(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function caseBlocked() {
  return session.blocked
}

export function clientUpdateRequired() {
  return session.updateRequired
}

class CaseSession {
  blocked = false
  updateRequired = false

  requireUpdate() {
    if (this !== session || this.updateRequired) return
    this.updateRequired = true
    this.blocked = true
    for (const listener of listeners) listener()
  }

  token: string | null = null
  pending: Promise<void> = Promise.resolve()

  async send(url: string, options: RequestInit, baseUrl = config.baseUrl) {
    const target = baseUrl + url
    if (!/^\/v1\/(profile|belege|steuerjahre|verlauf)(\/|\?|$)/.test(url)) return fetch(target, options)
    if (!options.method || options.method === 'GET') {
      const response = await fetch(target, options)
      // A background refetch must never upgrade a draft based on an older snapshot.
      if (response.ok) this.token ??= response.headers.get(header)
      return response
    }
    const write = this.pending.then(async () => {
      if (this !== session) throw new DOMException('Session changed', 'AbortError')
      if (this.blocked && (!url.includes('/advisor/') || url.includes('/actions/'))) {
        return new Response(JSON.stringify({ code: 'CASE_CHANGED' }), { status: 409, headers: { 'content-type': 'application/json' } })
      }
      const headers = new Headers(options.headers)
      if (!headers.has(header)) headers.set(header, this.token ?? 'empty')
      const response = await fetch(target, { ...options, headers })
      if (response.status === 409) {
        const problem = await response.clone().json().catch(() => null)
        if (problem?.code === 'CASE_CHANGED' && this === session) {
          this.blocked = true
          for (const listener of listeners) listener()
        }
      }
      // A newer snapshot reviewed in the owl or confirmation screen is local to that
      // action. Its success cannot authorise an overwrite from an older open form.
      if (response.ok && (!this.token || headers.get(header) === this.token)) {
        this.token = response.headers.get(header) ?? this.token
      }
      return response
    })
    this.pending = write.then(() => undefined, () => undefined)
    return write
  }
}

let session = new CaseSession()

export function resetCaseRevision() {
  session = new CaseSession()
  for (const listener of listeners) listener()
}

export async function sendReceiptUpload(baseUrl: string, body: FormData, signal?: AbortSignal | null) {
  const active = session
  const response = await active.send('/v1/belege/upload', {
    method: 'POST', credentials: 'include', body, ...(signal ? { signal } : {}),
  }, baseUrl)
  if (response.status === 428) active.requireUpdate()
  if (response.status === 401 || response.status === 409) {
    config.onApiError?.(new ApiError(response.status, await response.clone().json().catch(() => null), response.headers))
  }
  return response
}
