import { describe, expect, it } from 'vitest'
import { encryptStringSync, generateKey, parseKeySync } from '@47ng/cloak'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'
import { isPerUserCiphertext, parsePerUserCiphertext, PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'
import { createPerUserQueryInterceptor } from '../src/prisma/field-encryption.js'
import { rotateFieldEncryption, rotationKeys, valueState, type RotationStore, type RotationTarget } from '../src/prisma/field-key-rotation.js'

const MASTER_SECRET = Buffer.alloc(32, 7)
const PREVIOUS_MASTER = Buffer.alloc(32, 3)

function makeKeyRing(store = new InMemoryUserKeyStore(), current = MASTER_SECRET, previous: Buffer[] = []) {
  return new PerUserFieldKeyRing({
    keyStore: store,
    masterKeysProvider: () => ({ current, previous }),
  })
}

describe('ADR-0110 — Per-user field-encryption keyring & crypto-shredding', () => {
  it('encrypts under a per-user subkey (v2.aesgcm256…) and decrypts back to the exact clear text', async () => {
    const ring = makeKeyRing()
    const { ownerId, subkey } = await ring.getOrCreateSubkey('user-alpha')
    expect(ownerId).toBe('user-alpha')

    const cipher = ring.encryptField('02476291358', ownerId, subkey)
    expect(isPerUserCiphertext(cipher)).toBe(true)
    expect(cipher).toMatch(/^v\d+\.aesgcm256\./)

    const parsed = parsePerUserCiphertext(cipher)
    expect(parsed).not.toBeNull()
    expect(parsed!.ownerId).toBe('user-alpha')
    expect(ring.decryptField(parsed!, subkey)).toBe('02476291358')
  })

  it('derives distinct keys per user and binds AAD to the owner so user B cannot decrypt user A’s ciphertext', async () => {
    const ring = makeKeyRing()
    const a = await ring.getOrCreateSubkey('user-a')
    const b = await ring.getOrCreateSubkey('user-b')
    expect(a.subkey.equals(b.subkey)).toBe(false)

    const cipherA = ring.encryptField('DE89370400440532013000', a.ownerId, a.subkey)
    const parsedA = parsePerUserCiphertext(cipherA)!
    expect(() => ring.decryptField(parsedA, b.subkey)).toThrow()
  })

  it('maps shadow spouse ids (spouse_<userId>_<year>) to the owning account’s key (ADR-0110 Decision 5)', async () => {
    const store = new InMemoryUserKeyStore()
    const ring = makeKeyRing(store)
    const main = await ring.getOrCreateSubkey('acc-123')
    const spouse = await ring.getOrCreateSubkey('spouse_acc-123_2025')

    expect(spouse.ownerId).toBe('acc-123')
    expect(spouse.subkey.equals(main.subkey)).toBe(true)
    expect(await store.find('spouse_acc-123_2025')).toBeNull()
    expect(await store.find('acc-123')).not.toBeNull()
  })

  it('crypto-shredding: destroying a user’s key evicts the in-process cache and makes existing ciphertext irrecoverable', async () => {
    const store = new InMemoryUserKeyStore()
    const ring = makeKeyRing(store)
    const { ownerId, subkey } = await ring.getOrCreateSubkey('user-to-shred')
    const cipher = ring.encryptField('Geheimer Betrag 42000', ownerId, subkey)

    expect(await ring.getExistingSubkey('user-to-shred')).not.toBeNull()
    expect(await ring.destroy('user-to-shred')).toBe(true)

    // Both keystore row and in-process cache entry are gone immediately.
    expect(await store.find('user-to-shred')).toBeNull()
    expect(await ring.getExistingSubkey('user-to-shred')).toBeNull()
    expect(parsePerUserCiphertext(cipher)).not.toBeNull()
  })

  it('unwraps a user DEK wrapped under KEYSTORE_MASTER_KEY_PREVIOUS after a master-key rotation', async () => {
    const store = new InMemoryUserKeyStore()
    const beforeRotation = makeKeyRing(store, PREVIOUS_MASTER)
    const { ownerId, subkey } = await beforeRotation.getOrCreateSubkey('user-rot')
    const cipher = beforeRotation.encryptField('Steuer-ID 123', ownerId, subkey)

    const afterRotation = makeKeyRing(store, MASTER_SECRET, [PREVIOUS_MASTER])
    const unwrapped = await afterRotation.getExistingSubkey('user-rot')
    expect(unwrapped).not.toBeNull()
    expect(afterRotation.decryptField(parsePerUserCiphertext(cipher)!, unwrapped!)).toBe('Steuer-ID 123')
  })

  it('ADR-0110 Step 3 backfill: rotateFieldEncryption with userKeyRing migrates legacy v1 global-key rows to per-user v2 keys', async () => {
    const globalKey = generateKey()
    const keys = rotationKeys({ encryptionKey: globalKey, decryptionKeys: [] })
    const ring = makeKeyRing()
    const target: RotationTarget = {
      model: 'Profile',
      table: 'Profile',
      idColumn: 'id',
      ownerColumn: 'userId',
      columns: ['firstName', 'steuerId'],
    }
    const rows: Record<string, string | null>[] = [
      {
        id: 'p1',
        userId: 'u1',
        firstName: encryptStringSync('Anna', parseKeySync(globalKey)),
        steuerId: encryptStringSync('02476291358', parseKeySync(globalKey)),
      },
      {
        id: 'p2',
        userId: 'u2',
        firstName: encryptStringSync('Jonas', parseKeySync(globalKey)),
        steuerId: null,
      },
    ]
    const store: RotationStore = {
      page: async (_t, afterId) => (afterId === null ? rows.map((r) => ({ ...r })) : []),
      write: async (_t, id, changes) => {
        const row = rows.find((r) => r.id === id)!
        for (const [col, change] of Object.entries(changes)) {
          if (row[col] !== change.from) return false
          row[col] = change.to
        }
        return true
      },
    }

    const [checkBefore] = await rotateFieldEncryption(store, keys, { check: true, userKeyRing: ring }, [target])
    expect(checkBefore).toMatchObject({ rows: 2, retired: 3, reEncrypted: 0 })

    const [migrated] = await rotateFieldEncryption(store, keys, { userKeyRing: ring }, [target])
    expect(migrated).toMatchObject({ rows: 2, reEncrypted: 2, retired: 0, unknownKey: 0 })

    expect(isPerUserCiphertext(rows[0]!.firstName!)).toBe(true)
    expect(isPerUserCiphertext(rows[0]!.steuerId!)).toBe(true)
    expect(isPerUserCiphertext(rows[1]!.firstName!)).toBe(true)
    expect(valueState(rows[0]!.firstName ?? null, keys)).toBe('current')

    const u1Key = (await ring.getExistingSubkey('u1'))!
    const u2Key = (await ring.getExistingSubkey('u2'))!
    expect(ring.decryptField(parsePerUserCiphertext(rows[0]!.firstName!)!, u1Key)).toBe('Anna')
    expect(ring.decryptField(parsePerUserCiphertext(rows[0]!.steuerId!)!, u1Key)).toBe('02476291358')
    expect(ring.decryptField(parsePerUserCiphertext(rows[1]!.firstName!)!, u2Key)).toBe('Jonas')
  })

  it('schemaFieldEncryption with userKeyRing encrypts writes under v2 per-user keys, dual-reads v1 and v2, and fails closed after crypto-shredding', async () => {
    const globalKey = generateKey()
    const ring = makeKeyRing()
    const handler = createPerUserQueryInterceptor({ encryptionKey: globalKey, decryptionKeys: [], userKeyRing: ring })

    let storedArgs: Record<string, unknown> = {}
    const created = (await handler({
      model: 'Profile',
      operation: 'create',
      args: { data: { userId: 'u-ext-1', firstName: 'Anna', lastName: 'Beispiel', steuerId: '02476291358' } },
      query: async (mutatedArgs: Record<string, unknown>) => {
        storedArgs = mutatedArgs
        return structuredClone(mutatedArgs.data)
      },
    })) as Record<string, unknown>

    // Returned row is decrypted back to clear text.
    expect(created).toMatchObject({ userId: 'u-ext-1', firstName: 'Anna', lastName: 'Beispiel', steuerId: '02476291358' })
    // What went to the database is v2 per-user ciphertext.
    const rawData = (storedArgs as unknown as { data: Record<string, string> }).data
    expect(isPerUserCiphertext(rawData.firstName!)).toBe(true)
    expect(isPerUserCiphertext(rawData.steuerId!)).toBe(true)

    // Dual-read: a legacy v1 global-key field and a v2 per-user field in the same row both decrypt cleanly.
    const legacyV1Last = encryptStringSync('Altname', parseKeySync(globalKey))
    const dualRead = (await handler({
      model: 'Profile',
      operation: 'findUnique',
      args: { where: { userId: 'u-ext-1' } },
      query: async () => ({
        userId: 'u-ext-1',
        firstName: rawData.firstName,
        lastName: legacyV1Last,
        steuerId: rawData.steuerId,
      }),
    })) as Record<string, unknown>
    expect(dualRead).toEqual({
      userId: 'u-ext-1',
      firstName: 'Anna',
      lastName: 'Altname',
      steuerId: '02476291358',
    })

    // Crypto-shredding: once the user's key is destroyed, reading a strict column (steuerId) fails closed.
    await ring.destroy('u-ext-1')
    await expect(
      handler({
        model: 'Profile',
        operation: 'findUnique',
        args: { where: { userId: 'u-ext-1' } },
        query: async () => ({
          userId: 'u-ext-1',
          firstName: rawData.firstName,
          lastName: rawData.lastName,
          steuerId: rawData.steuerId,
        }),
      }),
    ).rejects.toThrow(/crypto-shredded/)
  })
})
