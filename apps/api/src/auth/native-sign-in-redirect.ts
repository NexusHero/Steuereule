import type { BetterAuthPlugin } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'
import { parseSetCookieHeader } from 'better-auth/cookies'
import { NATIVE_APP_SCHEME_ORIGIN } from './trusted-origins.js'

/** The query parameter the native app finds its session token in once the provider's sign-in redirected back. */
export const NATIVE_SIGN_IN_TOKEN_PARAM = 'token'

/**
 * Social sign-in of the native app (ADR-0122): the app opens the provider in the system browser and the provider ends
 * at better-auth's callback, which sets the session cookie and redirects to `steuereule://…`. A browser session has no
 * way to hand a cookie to the app, and the app does not use cookies: it keeps the signed session token that the bearer
 * plugin answers a sign-in with (`set-auth-token`). A redirect carries no such header, so the same token is put on the
 * redirect to the app's own scheme, the one place only the app receives it (the system browser session returns that URL
 * to the app that opened it). Redirects to any web origin are left alone; the token never travels in a web address.
 */
export const nativeSignInRedirectPlugin: BetterAuthPlugin = {
  id: 'native-sign-in-redirect',
  hooks: {
    after: [
      {
        matcher: (context) => context.path?.startsWith('/callback') === true || context.path?.startsWith('/oauth2/callback') === true,
        handler: createAuthMiddleware(async (ctx) => {
          const headers = ctx.context.responseHeaders
          const location = headers?.get('location')
          if (!location?.startsWith(NATIVE_APP_SCHEME_ORIGIN)) return
          const setCookie = headers?.get('set-cookie')
          if (!setCookie) return
          const session = parseSetCookieHeader(setCookie).get(ctx.context.authCookies.sessionToken.name)
          if (!session?.value || session['max-age'] === 0) return
          const target = new URL(location)
          target.searchParams.set(NATIVE_SIGN_IN_TOKEN_PARAM, session.value)
          ctx.setHeader('location', target.toString())
        }),
      },
    ],
  },
}
