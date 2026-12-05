import { SESSION_TOKEN_KEY, type SessionTokenStorage } from '../../auth/session-token-storage'

/**
 * The better-auth session token of the native app (ADR-0122, #165). It lives in the secure store and nowhere
 * else: never in AsyncStorage or the preference store, never logged. The holder reads the store once and keeps
 * the value in memory for the running session, so a request does not wait for the keychain.
 */
export interface SessionTokenHolder {
  readonly get: () => Promise<string | null>
  readonly set: (token: string) => Promise<void>
  readonly clear: () => Promise<void>
}

export function createSessionTokenHolder(storage: SessionTokenStorage): SessionTokenHolder {
  let loaded = false
  let token: string | null = null
  return {
    async get() {
      if (!loaded) {
        token = await storage.get(SESSION_TOKEN_KEY)
        loaded = true
      }
      return token
    },
    async set(next) {
      token = next
      loaded = true
      await storage.set(SESSION_TOKEN_KEY, next)
    },
    async clear() {
      token = null
      loaded = true
      await storage.remove(SESSION_TOKEN_KEY)
    },
  }
}
