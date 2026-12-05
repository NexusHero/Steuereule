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

/**
 * Whether this is the first run of this installation. The iOS keychain keeps an item across an uninstall, the app's
 * own storage does not: without this check a reinstalled app would come back signed in, but with the biometric lock
 * (a preference in the app's storage) gone.
 */
export interface InstallationMarker {
  readonly isFirstRun: () => boolean
  readonly markInstalled: () => void
}

export function createSessionTokenHolder(storage: SessionTokenStorage, installation?: InstallationMarker): SessionTokenHolder {
  let loaded = false
  let token: string | null = null
  let settled: Promise<void> | null = null

  // Before the first read or write: a token left from an earlier installation is dropped, never used.
  function settleInstallation(): Promise<void> {
    settled ??= (async () => {
      if (installation === undefined || !installation.isFirstRun()) return
      await storage.remove(SESSION_TOKEN_KEY)
      installation.markInstalled()
    })().catch((error: unknown) => {
      settled = null
      throw error
    })
    return settled
  }

  return {
    async get() {
      await settleInstallation()
      if (!loaded) {
        token = await storage.get(SESSION_TOKEN_KEY)
        loaded = true
      }
      return token
    },
    async set(next) {
      await settleInstallation()
      token = next
      loaded = true
      await storage.set(SESSION_TOKEN_KEY, next)
    },
    async clear() {
      await settleInstallation()
      token = null
      loaded = true
      await storage.remove(SESSION_TOKEN_KEY)
    },
  }
}
