// ADR-0123: bucket and database share no transaction, so the order of the two writes is what keeps them
// consistent. Whatever fails in between, a row never points at a removed object; at worst an object has no row.
import { describe, expect, it } from 'vitest'
import type { EncryptedPrismaClient } from '../src/prisma/encrypted-prisma.provider.js'
import { EnvelopeCryptoService } from '../src/storage/envelope-crypto.service.js'
import { ObjectStorageReceiptAdapter } from '../src/storage/object-storage.adapter.prisma.js'
import { InMemoryObjectStore } from './fakes/in-memory-object-store.js'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'

interface Row {
  receiptId: string
  userId: string
  mimeType: string
  byteLength: number
  contentMac: string
  iv: Uint8Array
  authTag: Uint8Array
  objectKey: string
  keyVersion: number
}

const PDF = Buffer.from('%PDF-1.7 beleg')

/** The receipt-file table as the adapter uses it, with a switch to make the next row write fail. */
function fakeTable(order: string[]) {
  const rows = new Map<string, Row>()
  const control = { failNextWrite: false }
  const matches = (row: Row, where: Partial<Row>) => Object.entries(where).every(([field, value]) => row[field as keyof Row] === value)
  const receiptFile = {
    create: async ({ data }: { data: Row }) => {
      if (control.failNextWrite) {
        control.failNextWrite = false
        throw new Error('database unavailable')
      }
      if (rows.has(data.receiptId)) throw new Error('unique constraint: belegId')
      order.push(`row ${data.objectKey}`)
      rows.set(data.receiptId, data)
    },
    updateMany: async ({ where, data }: { where: Partial<Row>; data: Omit<Row, 'receiptId'> }) => {
      const hit = [...rows.values()].filter((row) => matches(row, where))
      for (const row of hit) {
        rows.set(row.receiptId, { ...row, ...data })
        order.push(`row switched ${data.objectKey}`)
      }
      return { count: hit.length }
    },
    findFirst: async ({ where }: { where: Partial<Row> }) => [...rows.values()].find((row) => matches(row, where)) ?? null,
    deleteMany: async ({ where }: { where: Partial<Row> }) => {
      const gone = [...rows.values()].filter((row) => matches(row, where))
      for (const row of gone) {
        rows.delete(row.receiptId)
        order.push(`row deleted ${row.objectKey}`)
      }
      return { count: gone.length }
    },
    findMany: async ({ where }: { where: Partial<Row> }) => [...rows.values()].filter((row) => matches(row, where)),
    aggregate: async () => ({ _count: { _all: rows.size }, _sum: { byteLength: 0 } }),
  }
  return { prisma: { receiptFile } as unknown as EncryptedPrismaClient, rows, control }
}

/** The object store, noting each write and removal in the shared order. */
class RecordingStore extends InMemoryObjectStore {
  failNextPut = false
  failDeletes = false
  constructor(private readonly order: string[]) {
    super()
  }
  override async put(key: string, body: Buffer): Promise<void> {
    if (this.failNextPut) {
      this.failNextPut = false
      throw new Error('bucket unavailable')
    }
    this.order.push(`object ${key}`)
    await super.put(key, body)
  }
  override async delete(key: string): Promise<void> {
    if (this.failDeletes) throw new Error('bucket unavailable')
    this.order.push(`object deleted ${key}`)
    await super.delete(key)
  }
}

function setup() {
  const order: string[] = []
  const table = fakeTable(order)
  const objects = new RecordingStore(order)
  const adapter = new ObjectStorageReceiptAdapter(table.prisma, new EnvelopeCryptoService(), new InMemoryUserKeyStore(), objects)
  return { adapter, objects, order, ...table }
}

/** The one object key the table names for a Beleg. */
const keyOf = (rows: Map<string, Row>, receiptId: string) => rows.get(receiptId)!.objectKey

describe('ObjectStorageReceiptAdapter', () => {
  it('writes the object before the row that points at it, and stores only ciphertext in the bucket', async () => {
    const { adapter, objects, order, rows } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    const key = keyOf(rows, 'r1')
    expect(key.startsWith('u1/r1/')).toBe(true)
    expect(order).toEqual([`object ${key}`, `row ${key}`])
    expect(objects.objects.get(key)!.body.includes(Buffer.from('beleg'))).toBe(false)
    expect((await adapter.get('u1', 'r1'))?.buffer).toEqual(PDF)
  })

  it('a bucket that refuses the write leaves no row', async () => {
    const { adapter, objects, rows } = setup()
    objects.failNextPut = true
    await expect(adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })).rejects.toThrow(/bucket/)
    expect(rows.size).toBe(0)
  })

  it('a row that cannot be written leaves an object without a row, for the orphan sweep', async () => {
    const { adapter, objects, rows, control } = setup()
    control.failNextWrite = true
    await expect(adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })).rejects.toThrow(/database/)
    expect(rows.size).toBe(0)
    expect(objects.objects.size).toBe(1)
  })

  it('never replaces an object: a second file for the same Beleg is refused and the first stays readable', async () => {
    const { adapter, objects, rows } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    const first = keyOf(rows, 'r1')
    await expect(adapter.put({ userId: 'u1', receiptId: 'r1', buffer: Buffer.from('%PDF-1.7 other'), mimeType: 'application/pdf' })).rejects.toThrow(/unique/)
    expect(keyOf(rows, 'r1')).toBe(first)
    expect((await adapter.get('u1', 'r1'))?.buffer).toEqual(PDF)
    expect(objects.objects.size).toBe(2)
  })

  it('removes the row before the object; an object that cannot be removed stays for the sweep and the delete still succeeds', async () => {
    const { adapter, objects, order, rows } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    const key = keyOf(rows, 'r1')
    order.length = 0
    await expect(adapter.delete('u1', 'r1')).resolves.toBe(true)
    expect(order).toEqual([`row deleted ${key}`, `object deleted ${key}`])

    await adapter.put({ userId: 'u1', receiptId: 'r2', buffer: PDF, mimeType: 'application/pdf' })
    const second = keyOf(rows, 'r2')
    objects.failDeletes = true
    await expect(adapter.delete('u1', 'r2')).resolves.toBe(true)
    expect(await adapter.get('u1', 'r2')).toBeNull()
    expect(objects.objects.has(second)).toBe(true)
  })

  it('answers null for a row whose object is gone (a database restored to an earlier point)', async () => {
    const { adapter, objects, rows } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    objects.objects.delete(keyOf(rows, 'r1'))
    expect(await adapter.get('u1', 'r1')).toBeNull()
    expect(await adapter.getMeta('u1', 'r1')).toMatchObject({ mimeType: 'application/pdf' })
  })

  it('moves a guest file into a new object under the account; the row switches only on commit, the old object stays for the caller', async () => {
    const { adapter, objects, rows } = setup()
    await adapter.put({ userId: 'guest', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    const guestKey = keyOf(rows, 'r1')

    const prepared = (await adapter.prepareMove('guest', 'account', 'r1'))!
    expect(prepared.fromObjectKey).toBe(guestKey)
    expect(prepared.toObjectKey.startsWith('account/r1/')).toBe(true)
    // Prepared, not switched: the row still names the guest's object.
    expect(rows.get('r1')).toMatchObject({ userId: 'guest', objectKey: guestKey })

    await expect(adapter.commitMove(prepared)).resolves.toBe(true)
    expect(rows.get('r1')).toMatchObject({ userId: 'account', objectKey: prepared.toObjectKey })
    expect((await adapter.get('account', 'r1'))?.buffer).toEqual(PDF)
    expect(objects.objects.has(guestKey)).toBe(true)

    await adapter.discardObjects([guestKey])
    expect(objects.objects.has(guestKey)).toBe(false)
  })

  it('of two takeovers of one file at the same time, the second switch finds the row moved and changes nothing', async () => {
    const { adapter, rows } = setup()
    await adapter.put({ userId: 'guest', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    const first = (await adapter.prepareMove('guest', 'account', 'r1'))!
    const second = (await adapter.prepareMove('guest', 'account', 'r1'))!
    expect(first.toObjectKey).not.toBe(second.toObjectKey)

    await expect(adapter.commitMove(first)).resolves.toBe(true)
    await expect(adapter.commitMove(second)).resolves.toBe(false)
    expect(rows.get('r1')).toMatchObject({ objectKey: first.toObjectKey })
    expect((await adapter.get('account', 'r1'))?.buffer).toEqual(PDF)
  })

  it('prepares nothing when the guest has no file', async () => {
    const { adapter } = setup()
    expect(await adapter.prepareMove('guest', 'account', 'r1')).toBeNull()
  })
})
