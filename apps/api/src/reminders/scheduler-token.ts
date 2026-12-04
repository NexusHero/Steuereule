import { createPublicKey, verify, type JsonWebKey } from 'node:crypto'
import { resolveBetterAuthUrl } from '../auth/better-auth-env.js'

/**
 * ADR-0118 §8: the reminder run is started by a Cloud Scheduler job that sends an OIDC ID token of its own service
 * account. The token is an RS256 JWT signed by Google; it is checked here with node:crypto against Google's published
 * keys: signature, issuer, audience, expiry and the service account's verified e-mail. Nothing else is accepted.
 */

export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])
/** Clock skew tolerated between Google and this instance. */
const SKEW_S = 60
const MIN_REFRESH_MS = 60_000
const DEFAULT_MAX_AGE_MS = 60 * 60 * 1000

/** The run's path; with the API's own origin it is the audience the scheduler mints its token for (`infra/gcp/reminders.tf`). */
export const REMINDER_RUN_PATH = '/internal/reminders/run'

export interface SchedulerAuthConfig {
  /** The audience of the token: the run's URL on this API's origin (BETTER_AUTH_URL). */
  readonly audience: string
  /** The e-mail of the scheduler's service account. */
  readonly serviceAccount: string
}

/** Off without the scheduler's service account (the run answers 404, no reminder is sent). */
export function resolveSchedulerAuth(env: NodeJS.ProcessEnv = process.env): SchedulerAuthConfig | undefined {
  const serviceAccount = env.REMINDER_SCHEDULER_SERVICE_ACCOUNT?.trim() ?? ''
  if (serviceAccount === '') return undefined
  return { audience: `${withoutTrailingSlashes(resolveBetterAuthUrl(env))}${REMINDER_RUN_PATH}`, serviceAccount }
}

/** The URL without the slashes it ends in; a loop, linear in the length (a `/\/+$/` backtracks on a run of slashes). */
export function withoutTrailingSlashes(url: string): string {
  let end = url.length
  while (end > 0 && url[end - 1] === '/') end -= 1
  return url.slice(0, end)
}

/** The signing keys; `refresh` asks for a new fetch because a key id was not found. */
export type KeySource = (now: number, options?: { refresh?: boolean }) => Promise<readonly JsonWebKey[]>

type FetchCerts = (url: string) => Promise<{ ok: boolean; headers: Headers; json(): Promise<unknown> }>

/** Google's keys, cached for the `max-age` Google sends; a refresh at most once a minute. */
export function googleCertificates(fetchImpl: FetchCerts = (url) => fetch(url, { signal: AbortSignal.timeout(5_000) })): KeySource {
  let keys: readonly JsonWebKey[] = []
  let fetchedAt = Number.NEGATIVE_INFINITY
  let freshUntil = Number.NEGATIVE_INFINITY
  return async (now, options) => {
    const stale = now >= freshUntil
    const refreshAllowed = options?.refresh === true && now - fetchedAt >= MIN_REFRESH_MS
    if (!stale && !refreshAllowed) return keys
    fetchedAt = now
    try {
      const response = await fetchImpl(GOOGLE_CERTS_URL)
      if (!response.ok) return keys
      const body = (await response.json()) as { keys?: unknown }
      keys = Array.isArray(body.keys) ? (body.keys as JsonWebKey[]) : []
      const maxAge = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')
      freshUntil = now + (maxAge ? Number(maxAge[1]) * 1000 : DEFAULT_MAX_AGE_MS)
    } catch {
      // Unreachable: the keys held so far stay; with none, nothing is accepted.
    }
    return keys
  }
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const BASE64URL = /^[A-Za-z0-9_-]+$/

export class SchedulerTokenVerifier {
  constructor(
    private readonly config: SchedulerAuthConfig,
    private readonly keys: KeySource = googleCertificates(),
  ) {}

  /** True only for `Bearer <token>` with a token Google signed for the configured audience and service account. */
  async verify(authorization: string | undefined, now = Date.now()): Promise<boolean> {
    if (authorization === undefined || !authorization.startsWith('Bearer ')) return false
    const parts = authorization.slice('Bearer '.length).trim().split('.')
    if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) return false
    const [encodedHeader, encodedPayload, encodedSignature] = parts as [string, string, string]
    const header = decodeJson(encodedHeader)
    const payload = decodeJson(encodedPayload)
    if (header === null || payload === null) return false
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return false

    const key = await this.keyFor(header.kid, now)
    if (key === undefined) return false
    let signed: boolean
    try {
      signed = verify('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(encodedSignature, 'base64url'))
    } catch {
      return false
    }
    if (!signed) return false

    const seconds = now / 1000
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
    return (
      typeof payload.iss === 'string' &&
      GOOGLE_ISSUERS.has(payload.iss) &&
      audiences.includes(this.config.audience) &&
      typeof payload.exp === 'number' &&
      payload.exp + SKEW_S > seconds &&
      typeof payload.iat === 'number' &&
      payload.iat - SKEW_S <= seconds &&
      payload.email === this.config.serviceAccount &&
      payload.email_verified === true
    )
  }

  private async keyFor(kid: string, now: number): Promise<JsonWebKey | undefined> {
    const find = (keys: readonly JsonWebKey[]) => keys.find((candidate) => (candidate as { kid?: unknown }).kid === kid && candidate.kty === 'RSA')
    return find(await this.keys(now)) ?? find(await this.keys(now, { refresh: true }))
  }
}
