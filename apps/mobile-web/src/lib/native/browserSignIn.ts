import type { BrowserSignInResult } from './browserSignInRedirect'

/** The system browser session of a social sign-in. A browser build redirects the page itself and never asks here. */
export const browserSignIn = {
  isSupported: false,
  run: async (_authorizationUrl: string, _redirectUrl: string): Promise<BrowserSignInResult> => ({ status: 'failed' }),
}
