/**
 * The native app's session token as an `Authorization: Bearer` header (ADR-0122 rule 4, ADR-0012 §3).
 *
 * It is the very session the web keeps in its cookie: the `bearer()` plugin of better-auth turns the header into the
 * session cookie before the session is looked up, so the same row, the same expiry, the same revoke, the same second
 * factor and the same row-level security apply. This module only tells that token apart from the other bearer the API
 * knows, the OAuth access token of an MCP assistant (ADR-0052), which stays good for the MCP endpoint alone.
 *
 * The plugin is set to `requireSignature`, so a session bearer is always `<token>.<signature>`: exactly one dot. An
 * assistant's access token is a JWT (two dots) or a dot-free opaque string, so the shapes never overlap.
 */

const BEARER_PREFIX = 'Bearer '

/** The token of an `Authorization` header, or undefined when it is no bearer. */
export function bearerTokenOf(authorization: unknown): string | undefined {
  if (typeof authorization !== 'string' || !authorization.startsWith(BEARER_PREFIX)) return undefined
  return authorization.slice(BEARER_PREFIX.length).trim()
}

/** @pure-helper — whether the bearer token has the shape of a signed session token (`token.signature`, one dot). */
export function isSessionBearerToken(token: string): boolean {
  const parts = token.split('.')
  return parts.length === 2 && parts[0] !== '' && parts[1] !== ''
}
