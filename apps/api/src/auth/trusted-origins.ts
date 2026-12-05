/**
 * The one trusted-origin allowlist, shared by better-auth's own origin/CSRF check and the
 * `OriginCsrfGuard` that protects the `/v1` controllers (ADR-0012 §5's "single source of truth,
 * no second drifting copy" rule, ADR-0103). It is the CORS allowlist plus the web app's own
 * origin — the same formula better-auth's `trustedOrigins` option is given.
 *
 * It also holds the native app's own URL scheme (ADR-0122), the target better-auth may redirect a sign-in to
 * (`callbackURL: 'steuereule://…'`). A scheme is no browser origin: a web page can neither send it as `Origin` nor
 * be reached through it, so it adds nothing a cross-site page could use.
 */
export const NATIVE_APP_SCHEME_ORIGIN = 'steuereule://'

export function mergeTrustedOrigins(corsOrigins: readonly string[], webAppUrl: string): string[] {
  return [...new Set([...corsOrigins, new URL(webAppUrl).origin, NATIVE_APP_SCHEME_ORIGIN])]
}
