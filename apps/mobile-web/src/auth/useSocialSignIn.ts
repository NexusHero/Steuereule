import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../i18n/resources'
import { useAuthClient } from './AuthClientProvider'
import { authErrorKey } from './authErrors'
import { appleIdentity } from '../lib/native/appleIdentity'
import { isNativeApp } from '../lib/native/platform'
import { browserSignIn } from '../lib/native/browserSignIn'
import { NATIVE_SIGN_IN_CHALLENGE_HEADER, NATIVE_SIGN_IN_EXCHANGE_PATH, nativeSignInRedirect } from '../lib/native/browserSignInRedirect'
import { createPkcePair } from '../lib/native/pkce'
import { sessionTokenStore } from '../lib/session/sessionTokenStore'

export type SocialProvider = 'google' | 'apple'

/** Marks the sign-in page a failed provider sign-in returns to; better-auth appends `error=…` (WEB-33). */
export const SOCIAL_ERROR_MARKER = 'sozial'

/**
 * Where the provider sends the browser back (WEB-33). better-auth resolves a relative `callbackURL` against its
 * own host, so `'/'` landed on the API. Both addresses are absolute and on the web app's origin, which is a
 * trusted origin of better-auth. Outside a browser (native) the web origin is unknown and the relative root stays.
 */
export function socialCallbackUrls(returnTo?: string): { callbackURL: string; errorCallbackURL: string } {
  const origin = typeof window !== 'undefined' && typeof window.location?.origin === 'string' ? window.location.origin : ''
  if (origin === '') return { callbackURL: '/', errorCallbackURL: `/login?${SOCIAL_ERROR_MARKER}=1` }
  return {
    callbackURL: returnTo ?? `${origin}/`,
    errorCallbackURL: returnTo ?? `${origin}/login?${SOCIAL_ERROR_MARKER}=1`,
  }
}

export interface SocialSignInResult {
  /** Signs in with the provider; `returnTo` brings a re-authentication back to the page it started on (WEB-50). */
  readonly signIn: (provider: SocialProvider, returnTo?: string) => Promise<string | null>
  readonly isSubmitting: boolean
}

export function useSocialSignIn(): SocialSignInResult {
  const authClient = useAuthClient()
  const { t: tr } = useTranslation(APP_NS)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function signIn(provider: SocialProvider, returnTo?: string): Promise<string | null> {
    setIsSubmitting(true)
    try {
      if (isNativeApp()) {
        // The app has no page to redirect: Apple's own sheet hands an identity token over on iOS, and every other
        // provider signs in through the system browser session, which comes back to the app's verified https link with
        // a one-time code; the code and the PKCE verifier only this app holds are traded for the session token (ADR-0122).
        if (provider === 'apple' && appleIdentity.isSupported) {
          const identity = await appleIdentity.request()
          if (identity.status === 'cancelled') return null
          if (identity.status !== 'ok') return tr('auth.errGeneric')
          const { error } = await authClient.signIn.social({ provider, idToken: { token: identity.token, nonce: identity.nonce } })
          if (error?.code === 'PASSKEY_REQUIRED') return tr('auth.passkeyBrowser')
          return error ? tr(`auth.${authErrorKey(error)}`) : null
        }
        const redirect = nativeSignInRedirect()
        if (!browserSignIn.isSupported || sessionTokenStore === null || redirect === null) return tr('auth.errGeneric')
        const pkce = await createPkcePair()
        const { data, error } = await authClient.signIn.social(
          { provider, callbackURL: redirect, errorCallbackURL: redirect, disableRedirect: true },
          { headers: { [NATIVE_SIGN_IN_CHALLENGE_HEADER]: pkce.challenge } },
        )
        if (error) return tr(`auth.${authErrorKey(error)}`)
        if (!data?.url) return tr('auth.errGeneric')
        const result = await browserSignIn.run(data.url, redirect)
        if (result.status === 'passkey-required') return tr('auth.passkeyBrowser')
        if (result.status === 'cancelled') return null
        if (result.status !== 'ok') return tr('auth.errGeneric')
        // The answer carries the session token in `set-auth-token`; the app's fetch keeps it (nativeFetch.ts).
        const traded = await authClient.$fetch(NATIVE_SIGN_IN_EXCHANGE_PATH, { method: 'POST', body: { code: result.code, verifier: pkce.verifier } })
        if (traded.error) return tr('auth.errGeneric')
        // The session is read again with the stored token; the screens that watch it move on.
        authClient.$store.notify('$sessionSignal')
        return null
      }
      const { error } = await authClient.signIn.social({ provider, ...socialCallbackUrls(returnTo) })
      if (error) return tr(`auth.${authErrorKey(error)}`)
      return null
    } catch {
      return tr('auth.errGeneric')
    } finally {
      setIsSubmitting(false)
    }
  }

  return { signIn, isSubmitting }
}
