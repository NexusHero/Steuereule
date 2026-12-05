// ADR-0122 rule 5: the iOS keychain keeps the session token across an uninstall, the app's own storage (and with it
// the biometric lock flag) does not. A reinstalled app must start signed out, not signed in without its lock.
import { describe, expect, it, vi } from 'vitest'
import { SESSION_TOKEN_KEY, type SessionTokenStorage } from '../../auth/session-token-storage'
import { createSessionTokenHolder, type InstallationMarker } from './sessionTokenHolder'

function keychainWith(token: string | null) {
  const secure = new Map<string, string>(token === null ? [] : [[SESSION_TOKEN_KEY, token]])
  const storage: SessionTokenStorage = {
    set: vi.fn(async (k: string, v: string) => void secure.set(k, v)),
    get: vi.fn(async (k: string) => secure.get(k) ?? null),
    remove: vi.fn(async (k: string) => void secure.delete(k)),
  }
  return { secure, storage }
}

function installation(firstRun: boolean): InstallationMarker & { readonly marked: () => boolean } {
  let installed = !firstRun
  return { isFirstRun: () => !installed, markInstalled: () => void (installed = true), marked: () => installed }
}

describe('the session token holder across installations', () => {
  it('drops a token the keychain kept from an earlier installation, then marks this one installed', async () => {
    const { secure, storage } = keychainWith('token-of-the-old-install')
    const marker = installation(true)
    const holder = createSessionTokenHolder(storage, marker)
    expect(await holder.get()).toBeNull()
    expect(secure.has(SESSION_TOKEN_KEY)).toBe(false)
    expect(marker.marked()).toBe(true)
  })

  it('keeps the token of this installation on a later run', async () => {
    const { storage } = keychainWith('token')
    const holder = createSessionTokenHolder(storage, installation(false))
    expect(await holder.get()).toBe('token')
    expect(storage.remove).not.toHaveBeenCalled()
  })

  it('never drops a token written by this installation, even when the sign-in comes before the first read', async () => {
    const { storage } = keychainWith('token-of-the-old-install')
    const holder = createSessionTokenHolder(storage, installation(true))
    await holder.set('fresh-token')
    expect(await holder.get()).toBe('fresh-token')
    expect(await createSessionTokenHolder(storage, installation(false)).get()).toBe('fresh-token')
  })

  it('checks the installation once per run', async () => {
    const { storage } = keychainWith(null)
    const marker = installation(true)
    const isFirstRun = vi.spyOn(marker, 'isFirstRun')
    const holder = createSessionTokenHolder(storage, marker)
    await Promise.all([holder.get(), holder.get(), holder.clear()])
    expect(isFirstRun).toHaveBeenCalledTimes(1)
  })

  it('tries again on the next call when the keychain could not drop the old token', async () => {
    const { storage } = keychainWith('token-of-the-old-install')
    vi.mocked(storage.remove).mockRejectedValueOnce(new Error('keychain busy'))
    const marker = installation(true)
    const holder = createSessionTokenHolder(storage, marker)
    await expect(holder.get()).rejects.toThrow('keychain busy')
    expect(marker.marked()).toBe(false)
    expect(await holder.get()).toBeNull()
    expect(marker.marked()).toBe(true)
  })
})
