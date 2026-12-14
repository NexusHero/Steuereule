import { expect, it, vi } from 'vitest'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'
import { runAsDatabaseUser } from '../src/common/database-identity.js'
import { PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'

it('a second replica rechecks the keystore on its next request after erasure', async () => {
  const keyStore = new InMemoryUserKeyStore()
  const opts = { keyStore, masterKeysProvider: () => ({ current: Buffer.alloc(32, 7), previous: [] }) }
  const first = new PerUserFieldKeyRing(opts)
  const second = new PerUserFieldKeyRing(opts)
  const owner = 'replica-owner'
  await first.getOrCreateSubkey(owner)
  const lookups = vi.spyOn(keyStore, 'find')
  await runAsDatabaseUser(owner, async () => {
    expect(await second.getExistingSubkey(owner)).not.toBeNull()
    expect(await second.getExistingSubkey(owner)).not.toBeNull()
  })
  expect(lookups).toHaveBeenCalledTimes(1)
  await first.destroy(owner)
  expect(await runAsDatabaseUser(owner, () => second.getExistingSubkey(owner))).toBeNull()
})
