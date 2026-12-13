/**
 * Where the system browser ends a social sign-in of the app (ADR-0122): an https address on the web app's host that
 * only this app opens, a verified Universal Link (iOS 17.4+) and App Link (Android). The host names the app in
 * /.well-known (e2e/cross-origin/static-server.mjs). The API appends a one-time code
 * (`apps/api/src/auth/native-sign-in.ts`), which opens the session only together with the PKCE verifier the app kept.
 */
export const NATIVE_SIGN_IN_CALLBACK_PATH = '/app/auth-callback'

/**
 * The callback address for the web origin the build names (`EXPO_PUBLIC_WEB_ORIGIN`, eas.json). Null without an https
 * origin: the app then offers no browser sign-in, because only a verified https link is the app's alone.
 */
export function nativeSignInRedirect(webOrigin: string | undefined = process.env.EXPO_PUBLIC_WEB_ORIGIN): string | null {
  if (!webOrigin) return null
  try {
    const origin = new URL(webOrigin)
    return origin.protocol === 'https:' ? `${origin.origin}${NATIVE_SIGN_IN_CALLBACK_PATH}` : null
  } catch {
    return null
  }
}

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
  | { readonly status: 'passkey-required' }
  | { readonly status: 'failed' }

/** The outcome in the redirect the system browser handed back; anything but our own callback with a code is a failure. */
export function parseNativeSignInRedirect(url: string, expected: string): BrowserSignInResult {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { status: 'failed' }
  }
  if (`${parsed.origin}${parsed.pathname}` !== expected) return { status: 'failed' }
  if (parsed.searchParams.get('error') === 'PASSKEY_REQUIRED') return { status: 'passkey-required' }
  const code = parsed.searchParams.get(NATIVE_SIGN_IN_CODE_PARAM)
  return parsed.searchParams.has('error') || code === null || code === '' ? { status: 'failed' } : { status: 'ok', code }
}
