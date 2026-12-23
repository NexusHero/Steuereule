import { APP_PLATFORM_HEADER, APP_UPDATE_REQUIRED_CODE, APP_VERSION_HEADER, type NativePlatform } from '@steuereule/core'
import type { SessionTokenHolder } from '../session/sessionTokenHolder'

/** The header better-auth's bearer plugin answers a sign-in with: the session token the app keeps (ADR-0122 rule 4). */
export const SESSION_TOKEN_RESPONSE_HEADER = 'set-auth-token'

const SIGN_OUT_PATH = '/api/auth/sign-out'
const API_PATH_PREFIX = '/v1/'

export interface NativeFetchDeps {
  readonly baseFetch: typeof fetch
  /** The API origin: only requests to it carry the version and the session token, never a third party's. */
  readonly apiBaseUrl: string
  readonly platform: NativePlatform
  readonly appVersion: string
  readonly session: SessionTokenHolder
  /** The API refused this app version (426): the root shows the blocking update screen. */
  readonly onUpdateRequired: () => void
  /** Runs before the sign-out request leaves, while the token still authenticates: drops the push device. */
  readonly beforeSignOut?: (() => Promise<void>) | undefined
  /** Runs once the server confirmed the sign-out: what belongs to the session on this device is forgotten. */
  readonly afterSignOut?: (() => void) | undefined
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.toString()
  return input.url
}

function isApiRequest(url: string, apiBaseUrl: string): boolean {
  return apiBaseUrl !== '' && (url === apiBaseUrl || url.startsWith(`${apiBaseUrl}/`) || url.startsWith(`${apiBaseUrl}?`))
}

async function isUpdateRequired(response: Response): Promise<boolean> {
  if (response.status !== 426) return false
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null)
  return typeof body === 'object' && body !== null && (body as { code?: unknown }).code === APP_UPDATE_REQUIRED_CODE
}

/**
 * The one `fetch` of the native app (ADR-0122). Toward the API it
 * - names the app version and platform on every request, which the server's minimum-version rule reads,
 * - sends a signed-in session as `Authorization: Bearer` and no cookie (the cookie jar of the OS is not the
 *   session); before a sign-in the cookie jar still carries the guest cookie the API hands out,
 * - keeps the token a sign-in hands back and forgets it on sign-out or when the server no longer knows it,
 * - turns the 426 "update required" answer into the blocking update screen.
 * The web build never installs it: there the cookie stays the session.
 */
export function createNativeFetch(deps: NativeFetchDeps): typeof fetch {
  return async (input, init) => {
    const url = urlOf(input)
    if (!isApiRequest(url, deps.apiBaseUrl)) return deps.baseFetch(input, init)

    const pathname = new URL(url).pathname
    const isSignOut = pathname === SIGN_OUT_PATH
    if (isSignOut && deps.beforeSignOut) await deps.beforeSignOut().catch(() => undefined)

    const token = await deps.session.get()
    const headers = new Headers(input instanceof Request ? input.headers : undefined)
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value))
    headers.set(APP_VERSION_HEADER, deps.appVersion)
    headers.set(APP_PLATFORM_HEADER, deps.platform)
    if (token !== null) headers.set('authorization', `Bearer ${token}`)

    const response = await deps.baseFetch(input, { ...init, headers, credentials: token === null ? 'include' : 'omit' })

    const issued = response.headers.get(SESSION_TOKEN_RESPONSE_HEADER)
    if (issued !== null && issued !== '') await deps.session.set(issued)
    // A 401 on /v1 with a token: the server no longer knows this session (revoked, expired). A 401 on the auth
    // routes is a wrong password and says nothing about the stored session.
    const sessionGone = response.status === 401 && token !== null && pathname.startsWith(API_PATH_PREFIX)
    if ((isSignOut && response.ok) || sessionGone) await deps.session.clear()
    if (isSignOut && response.ok) deps.afterSignOut?.()
    if (await isUpdateRequired(response)) deps.onUpdateRequired()
    return response
  }
}
