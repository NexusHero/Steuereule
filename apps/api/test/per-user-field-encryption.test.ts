import { describe, expect, it, vi } from 'vitest'
import { encryptStringSync, generateKey, parseKeySync } from '@47ng/cloak'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'
import { runAsDatabaseUser } from '../src/common/database-identity.js'
import { isPerUserCiphertext, parsePerUserCiphertext, PerUserFieldKeyRing } from '../src/keystore/per-user-field-encryption.js'
import { cloneArgs, createPerUserQueryInterceptor, resolvePerUserFieldEncryptionStage } from '../src/prisma/field-encryption.js'
import { encryptedFieldsOf, moveOwnedRows } from '../src/prisma/owned-row-move.js'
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
    const handler = createPerUserQueryInterceptor({ encryptionKey: globalKey, decryptionKeys: [], userKeyRing: ring, writePerUser: true })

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

describe('ADR-0110 review findings', () => {
  type Row = Record<string, unknown>
  const globalKey = generateKey()
  const handlerFor = (ring: PerUserFieldKeyRing, writePerUser = true) => createPerUserQueryInterceptor({ encryptionKey: globalKey, decryptionKeys: [], userKeyRing: ring, writePerUser })
  /** What a write sent to the database, without a database. */
  async function written(handler: ReturnType<typeof handlerFor>, model: string, operation: string, args: Row): Promise<Row> {
    let sent: Row = {}
    await handler({ model, operation, args, query: async (mutated: Row) => ((sent = mutated), {}) })
    return sent
  }

  it('the key follows the row, not the caller: an update without an owner in the query writes the global key, even inside a user request', async () => {
    const handler = handlerFor(makeKeyRing())
    const sent = await runAsDatabaseUser('partner-b', () => written(handler, 'Child', 'update', { where: { id: 'child-1' }, data: { firstName: 'Mia' } }))
    const value = (sent.data as Row).firstName as string
    expect(isPerUserCiphertext(value)).toBe(false)
    expect(value).toMatch(/^v1\.aesgcm256\./)
  })

  it('a partner writing into the household owner\'s row encrypts under the owner\'s key named in the where clause', async () => {
    const handler = handlerFor(makeKeyRing())
    const sent = await runAsDatabaseUser('partner-b', () => written(handler, 'Child', 'updateMany', { where: { id: 'child-1', userId: 'owner-a' }, data: { firstName: 'Mia' } }))
    expect(parsePerUserCiphertext((sent.data as Row).firstName as string)?.ownerId).toBe('owner-a')
  })

  it('stage "read" (ADR-0110 step 1) writes the global key even with a known owner, and still reads v2', async () => {
    const ring = makeKeyRing()
    const v2 = await written(handlerFor(ring, true), 'Profile', 'create', { data: { userId: 'u-r', firstName: 'Neu' } })
    const reader = handlerFor(ring, false)
    const v1 = await written(reader, 'Profile', 'create', { data: { userId: 'u-r', firstName: 'Alt' } })
    expect((v1.data as Row).firstName).toMatch(/^v1\.aesgcm256\./)
    const read = await reader({ model: 'Profile', operation: 'findUnique', args: { where: { userId: 'u-r' } }, query: async () => ({ userId: 'u-r', firstName: (v2.data as Row).firstName }) })
    expect(read).toEqual({ userId: 'u-r', firstName: 'Neu' })
  })

  it('integrity: a value that claims the per-user scheme but is damaged fails a strict column; plain text passes through as in the library', async () => {
    const handler = handlerFor(makeKeyRing())
    const read = (steuerId: string) => handler({ model: 'Profile', operation: 'findUnique', args: { where: { userId: 'u-i' } }, query: async () => ({ userId: 'u-i', steuerId }) })
    await expect(read('v2.aesgcm256.broken')).rejects.toThrow(/malformed per-user ciphertext/)
    await expect(read('any-text-without-an-envelope')).resolves.toEqual({ userId: 'u-i', steuerId: 'any-text-without-an-envelope' })
  })

  it('the arguments are copied without the bytes: Buffers stay by reference, the caller\'s object is not changed', () => {
    const bytes = Buffer.from('%PDF-1.4')
    const args = { data: { userId: 'u', cipherBytes: bytes, nested: [{ firstName: 'x' }] } }
    const copy = cloneArgs(args)
    copy.data.nested[0]!.firstName = 'y'
    expect(copy.data.cipherBytes).toBe(bytes)
    expect(args.data.nested[0]!.firstName).toBe('x')
  })

  it('moving a guest\'s rows re-keys them for the account, so the sweep destroying the guest key loses nothing', async () => {
    const store = new InMemoryUserKeyStore()
    const ring = makeKeyRing(store)
    const handler = handlerFor(ring)
    const table = new Map<string, Row>()
    const call = (operation: string, args: Row, query: (mutated: Row) => unknown) => handler({ model: 'Profile', operation, args, query: async (mutated: Row) => query(mutated) })
    const delegate = {
      updateMany: async () => ({ count: 0 }),
      findMany: (args: { where: Row; select: Record<string, true> }) =>
        call('findMany', args, () => [...table.values()].filter((row) => row.userId === args.where.userId).map((row) => structuredClone(row))) as Promise<Row[]>,
      update: (args: { where: Row; data: Row }) =>
        call('update', args, (mutated) => {
          const row = table.get(args.where.id as string)!
          Object.assign(row, mutated.data)
          return structuredClone(row)
        }),
    }
    await call('create', { data: { id: 'p1', userId: 'guest-1', firstName: 'Gast', steuerId: '02476291358' } }, (mutated) => table.set('p1', structuredClone(mutated.data as Row)))
    expect(parsePerUserCiphertext(table.get('p1')!.firstName as string)?.ownerId).toBe('guest-1')

    expect(await moveOwnedRows(delegate, 'Profile', { userId: 'guest-1' }, 'account-1')).toBe(1)
    await ring.destroy('guest-1')

    const row = table.get('p1')!
    expect(row.userId).toBe('account-1')
    expect(parsePerUserCiphertext(row.steuerId as string)?.ownerId).toBe('account-1')
    const read = await call('findUnique', { where: { userId: 'account-1' } }, () => structuredClone(row))
    expect(read).toMatchObject({ firstName: 'Gast', steuerId: '02476291358' })
  })

  it('a model without encrypted columns is moved with one updateMany', async () => {
    const updateMany = vi.fn(async () => ({ count: 3 }))
    expect(await moveOwnedRows({ updateMany, findMany: vi.fn(), update: vi.fn() }, 'TaxYear', { userId: 'g' }, 'a')).toBe(3)
    expect(updateMany).toHaveBeenCalledWith({ where: { userId: 'g' }, data: { userId: 'a' } })
    expect(encryptedFieldsOf('TaxYear')).toEqual([])
  })

  it('rewrites where: { email: { equals } } to where: { emailHash: { equals } } when deleteAtPath removes the leaf object', async () => {
    const handler = handlerFor(makeKeyRing())
    const sent = await written(handler, 'User', 'findFirst', { where: { email: { equals: 'user@example.com' } } })
    expect(sent).toEqual({ where: { emailHash: { equals: expect.stringMatching(/^[0-9a-f]{64}$/) } } })
  })

  it('FIELD_ENCRYPTION_PER_USER picks the stage, "read" by default, and refuses anything else', () => {
    expect(resolvePerUserFieldEncryptionStage({})).toBe('read')
    expect(resolvePerUserFieldEncryptionStage({ FIELD_ENCRYPTION_PER_USER: 'write' })).toBe('write')
    expect(resolvePerUserFieldEncryptionStage({ FIELD_ENCRYPTION_PER_USER: 'off' })).toBe('off')
    expect(() => resolvePerUserFieldEncryptionStage({ FIELD_ENCRYPTION_PER_USER: 'on' })).toThrow(/off, read or write/)
  })
})
