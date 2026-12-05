/**
 * The identity token of Sign in with Apple, from the system sheet of the device (iOS only). The web uses the
 * redirect flow of better-auth instead and never asks here.
 */
export type AppleIdentity =
  /** `nonce` is the raw value whose SHA-256 Apple put into the token; better-auth needs it to accept the token. */
  | { readonly status: 'ok'; readonly token: string; readonly nonce: string }
  | { readonly status: 'cancelled' }
  | { readonly status: 'unavailable' }

export const appleIdentity = {
  isSupported: false,
  request: async (): Promise<AppleIdentity> => ({ status: 'unavailable' }),
}
