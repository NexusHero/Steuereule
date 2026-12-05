// ADR-0123: bucket and database share no transaction, so the order of the two writes is what keeps them
// consistent. Whatever fails in between, a row never points at a removed object; at worst an object has no row.
import { describe, expect, it } from 'vitest'
import type { EncryptedPrismaClient } from '../src/prisma/encrypted-prisma.provider.js'
import { EnvelopeCryptoService } from '../src/storage/envelope-crypto.service.js'
import { ObjectStorageReceiptAdapter } from '../src/storage/object-storage.adapter.prisma.js'
import { receiptObjectKey } from '../src/storage/object-store.js'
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
    upsert: async ({ where, create, update }: { where: { receiptId: string }; create: Row; update: Omit<Row, 'receiptId'> }) => {
      if (control.failNextWrite) {
        control.failNextWrite = false
        throw new Error('database unavailable')
      }
      order.push(`row ${create.objectKey}`)
      const existing = rows.get(where.receiptId)
      rows.set(where.receiptId, existing ? { ...existing, ...update } : create)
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

describe('ObjectStorageReceiptAdapter', () => {
  it('writes the object before the row that points at it, and stores only ciphertext in the bucket', async () => {
    const { adapter, objects, order } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    expect(order).toEqual(['object u1/r1', 'row u1/r1'])
    expect(objects.objects.get('u1/r1')!.body.includes(Buffer.from('beleg'))).toBe(false)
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
    expect(objects.objects.has('u1/r1')).toBe(true)
  })

  it('removes the row before the object; an object that cannot be removed stays for the sweep and the delete still succeeds', async () => {
    const { adapter, objects, order } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    order.length = 0
    await expect(adapter.delete('u1', 'r1')).resolves.toBe(true)
    expect(order).toEqual(['row deleted u1/r1', 'object deleted u1/r1'])

    await adapter.put({ userId: 'u1', receiptId: 'r2', buffer: PDF, mimeType: 'application/pdf' })
    objects.failDeletes = true
    await expect(adapter.delete('u1', 'r2')).resolves.toBe(true)
    expect(await adapter.get('u1', 'r2')).toBeNull()
    expect(objects.objects.has('u1/r2')).toBe(true)
  })

  it('answers null for a row whose object is gone (a database restored to an earlier point)', async () => {
    const { adapter, objects } = setup()
    await adapter.put({ userId: 'u1', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    objects.objects.delete('u1/r1')
    expect(await adapter.get('u1', 'r1')).toBeNull()
    expect(await adapter.getMeta('u1', 'r1')).toMatchObject({ mimeType: 'application/pdf' })
  })

  it('moves a guest file into a new object under the account and leaves the old one for the caller to discard', async () => {
    const { adapter, objects, rows } = setup()
    await adapter.put({ userId: 'guest', receiptId: 'r1', buffer: PDF, mimeType: 'application/pdf' })
    expect(await adapter.move('guest', 'account', 'r1')).toBe(receiptObjectKey('guest', 'r1'))
    expect(rows.get('r1')).toMatchObject({ userId: 'account', objectKey: 'account/r1' })
    expect((await adapter.get('account', 'r1'))?.buffer).toEqual(PDF)
    expect(objects.objects.has('guest/r1')).toBe(true)

    await adapter.discardObjects(['guest/r1'])
    expect(objects.objects.has('guest/r1')).toBe(false)
  })

  it('moves nothing and names no object when the guest has no file', async () => {
    const { adapter } = setup()
    expect(await adapter.move('guest', 'account', 'r1')).toBeNull()
  })
})
