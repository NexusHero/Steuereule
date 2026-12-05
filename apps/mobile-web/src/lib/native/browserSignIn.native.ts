import * as WebBrowser from 'expo-web-browser'
import { parseNativeSignInRedirect, type BrowserSignInResult } from './browserSignInRedirect'

/**
 * Opens the provider's page in the system's authentication session (ASWebAuthenticationSession on iOS, a Custom Tab on
 * Android) and waits for the redirect to the app's verified https callback with its one-time code. The session shares the browser's sign-ins and is
 * the sanctioned way for a provider page (Google refuses embedded web views).
 */
export const browserSignIn = {
  isSupported: true,
  run: async (authorizationUrl: string, redirectUrl: string): Promise<BrowserSignInResult> => {
    const result = await WebBrowser.openAuthSessionAsync(authorizationUrl, redirectUrl)
    return result.type === 'success' ? parseNativeSignInRedirect(result.url, redirectUrl) : { status: 'cancelled' }
  },
}
