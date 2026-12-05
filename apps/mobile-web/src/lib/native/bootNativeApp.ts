/**
 * Prepares the native app before the first request (ADR-0122): it installs the native `fetch`. In a browser it
 * does nothing and returns no fetch, so the web build is untouched. The native counterpart is
 * `bootNativeApp.native.ts`.
 */
export interface NativeBootResult {
  /** The fetch the auth client must use, so its calls carry the version headers and the session as well. */
  readonly fetchImpl: typeof fetch | undefined
}

export function bootNativeApp(_config: { readonly apiBaseUrl: string }): NativeBootResult {
  return { fetchImpl: undefined }
}
