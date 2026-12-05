// ADR-0122 rule 4 / #165: the native session token lives in the secure store only — never in AsyncStorage and
// never in the preference store. Two proofs: the sign-in -> request -> sign-out path writes nothing to the
// preference store, and the app carries no AsyncStorage dependency a token could drift into.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assertNoStorageWrites, stubStorageSetItem } from '../../../test/test-storage-guard'
import { createNativeFetch, SESSION_TOKEN_RESPONSE_HEADER } from './nativeFetch'
import { createSessionTokenHolder } from './sessionTokenHolder'
import { SESSION_TOKEN_KEY, type SessionTokenStorage } from '../../auth/session-token-storage'

afterEach(() => vi.unstubAllGlobals())

describe('the native session token stays out of the preference store', () => {
  let setItem: ReturnType<typeof stubStorageSetItem>
  beforeEach(() => {
    setItem = stubStorageSetItem('localStorage')
  })

  it('writes nothing to the preference store across a sign-in, a request and a sign-out', async () => {
    const secure = new Map<string, string>()
    const storage: SessionTokenStorage = {
      set: async (k, v) => void secure.set(k, v),
      get: async (k) => secure.get(k) ?? null,
      remove: async (k) => void secure.delete(k),
    }
    const responses = [
      new Response('{}', { status: 200, headers: { [SESSION_TOKEN_RESPONSE_HEADER]: 'secret-session-token' } }),
      new Response('{}', { status: 200 }),
      new Response('{}', { status: 200 }),
    ]
    const nativeFetch = createNativeFetch({
      baseFetch: (async () => responses.shift()!) as unknown as typeof fetch,
      apiBaseUrl: 'https://api.test',
      platform: 'android',
      appVersion: '2.0.0',
      session: createSessionTokenHolder(storage),
      onUpdateRequired: () => undefined,
    })

    await nativeFetch('https://api.test/api/auth/sign-in/email', { method: 'POST' })
    expect(secure.get(SESSION_TOKEN_KEY)).toBe('secret-session-token')
    await nativeFetch('https://api.test/v1/profile')
    await nativeFetch('https://api.test/api/auth/sign-out', { method: 'POST' })
    expect(secure.size).toBe(0)

    assertNoStorageWrites('localStorage', setItem)
  })

  it('has no AsyncStorage dependency a token could be written to', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '../../../package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(Object.keys(pkg.dependencies).filter((name) => /async-storage/i.test(name))).toEqual([])
  })

  it('keeps the preference store out of the token modules', () => {
    for (const file of ['sessionTokenHolder.ts', 'nativeFetch.ts', '../../auth/session-token-storage.ts', '../../auth/native-secure-store.ts']) {
      expect(readFileSync(join(__dirname, file), 'utf8'), file).not.toMatch(/^import .*(preferenceStorage|async-storage|kv-store)|localStorage\./m)
    }
  })
})
