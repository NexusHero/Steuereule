import { APIError } from 'better-auth/api'

/** The two endpoints that accept a provider's identity token from the client: sign-in and linking an account. */
const ID_TOKEN_PATHS = new Set(['/sign-in/social', '/link-social'])

/**
 * An Apple identity token is accepted only together with the nonce it was issued for (ADR-0122). The app asks Apple
 * with the SHA-256 of a fresh nonce and sends the raw value along; better-auth's Apple provider compares the two, but
 * only when a nonce is sent at all. Without this check a token caught from another sign-in, sent without a nonce,
 * would still be accepted for the rest of its hour.
 */
export function refuseAppleIdTokenWithoutNonce(path: string, body: unknown): void {
  if (!ID_TOKEN_PATHS.has(path) || typeof body !== 'object' || body === null) return
  const { provider, idToken } = body as { provider?: unknown; idToken?: unknown }
  if (provider !== 'apple' || typeof idToken !== 'object' || idToken === null) return
  const { nonce } = idToken as { nonce?: unknown }
  if (typeof nonce !== 'string' || nonce === '') {
    throw new APIError('BAD_REQUEST', { code: 'NONCE_REQUIRED', message: 'An Apple identity token needs the nonce it was issued for.' })
  }
}
