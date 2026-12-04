import { createAuthClient } from 'better-auth/react'
import { twoFactorClient } from 'better-auth/client/plugins'
import { passkeyClient } from '@better-auth/passkey/client'
import { oauthProviderClient } from '@better-auth/oauth-provider/client'

const AUTH_BASE_PATH = '/api/auth'

export function createAppAuthClient(baseUrl: string, fetchImpl?: typeof fetch): ReturnType<typeof createAuthClient> {
  return createAuthClient({
    baseURL: baseUrl,
    // The native app's fetch (ADR-0122): version headers and the bearer session. None in a browser.
    ...(fetchImpl !== undefined ? { fetchOptions: { customFetchImpl: fetchImpl } } : {}),
    basePath: AUTH_BASE_PATH,
    // An assistant's sign-in (ADR-0052 §2): the login page sends the signed OAuth request along, and
    // better-auth answers with where the connection goes on (the consent), which the client follows.
    plugins: [twoFactorClient(), passkeyClient(), oauthProviderClient()],
    sessionOptions: { refetchOnWindowFocus: true },
  })
}

export type AppAuthClient = ReturnType<typeof createAppAuthClient>
