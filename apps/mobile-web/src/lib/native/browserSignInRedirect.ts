/**
 * Where the system browser ends a social sign-in of the app (ADR-0122): better-auth redirects to the app's own scheme,
 * a trusted origin of the API, and the API appends a one-time code (`apps/api/src/auth/native-sign-in.ts`). The code
 * opens the session only together with the PKCE verifier the app kept.
 */
export const NATIVE_SIGN_IN_REDIRECT = 'steuereule://auth-callback'

/** The parameter the API puts the one-time code in. */
export const NATIVE_SIGN_IN_CODE_PARAM = 'code'

/** The header the app sends its PKCE challenge in when it asks for the provider's address. */
export const NATIVE_SIGN_IN_CHALLENGE_HEADER = 'x-native-sign-in-challenge'

/** Where the app trades the code and its verifier for the session token (answered in `set-auth-token`). */
export const NATIVE_SIGN_IN_EXCHANGE_PATH = '/native/sign-in/exchange'

export type BrowserSignInResult =
  | { readonly status: 'ok'; readonly code: string }
  /** The person closed the browser without finishing. */
  | { readonly status: 'cancelled' }
  /** The provider or the API refused, or the redirect carried no code. */
  | { readonly status: 'failed' }

/** The outcome in the redirect the system browser handed back; anything but our own redirect with a code is a failure. */
export function parseNativeSignInRedirect(url: string): BrowserSignInResult {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { status: 'failed' }
  }
  if (`${parsed.protocol}//${parsed.host}` !== NATIVE_SIGN_IN_REDIRECT) return { status: 'failed' }
  const code = parsed.searchParams.get(NATIVE_SIGN_IN_CODE_PARAM)
  return parsed.searchParams.has('error') || code === null || code === '' ? { status: 'failed' } : { status: 'ok', code }
}
