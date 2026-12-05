/**
 * Where the system browser ends a social sign-in of the app (ADR-0122): better-auth redirects to the app's own scheme,
 * a trusted origin of the API, and appends the signed session token (`apps/api/src/auth/native-sign-in-redirect.ts`).
 */
export const NATIVE_SIGN_IN_REDIRECT = 'steuereule://auth-callback'

/** The parameter the API puts the session token in. */
export const NATIVE_SIGN_IN_TOKEN_PARAM = 'token'

export type BrowserSignInResult =
  | { readonly status: 'ok'; readonly token: string }
  /** The person closed the browser without finishing. */
  | { readonly status: 'cancelled' }
  /** The provider or the API refused, or the redirect carried no session. */
  | { readonly status: 'failed' }

/** The outcome in the redirect the system browser handed back; anything but our own redirect with a token is a failure. */
export function parseNativeSignInRedirect(url: string): BrowserSignInResult {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { status: 'failed' }
  }
  if (`${parsed.protocol}//${parsed.host}` !== NATIVE_SIGN_IN_REDIRECT) return { status: 'failed' }
  const token = parsed.searchParams.get(NATIVE_SIGN_IN_TOKEN_PARAM)
  return parsed.searchParams.has('error') || token === null || token === '' ? { status: 'failed' } : { status: 'ok', token }
}
