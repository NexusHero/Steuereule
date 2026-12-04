// ADR-0059: the receipt key lives in the keystore database, outside the tax-data transaction.
// It must be destroyed BEFORE that transaction (a failure then leaves files unreadable, never
// readable-but-orphaned), and kept while a legal hold keeps rows that only this key opens (ADR-0110).
import { describe, expect, it } from 'vitest'
import { PrismaAccountDeletionRepository } from '../src/account/account-deletion.repository.prisma.js'
import { KEY_KEEPING_HOLD_RESOURCES } from '../src/account/key-keeping-holds.prisma.js'
import type { PrismaService } from '../src/prisma/prisma.service.js'
import { InMemoryUserKeyStore } from './fakes/in-memory-user-key-store.js'

interface HoldRow {
  readonly resource: string
  readonly resourceId: string | null
}

/** Answers `legalHold.count` the way the database would: only holds whose resource the query names. */
function prismaStub(holds: readonly HoldRow[], order: string[]): PrismaService {
  return {
    legalHold: {
      count: async (args: { where: { resource: { in: string[] } } }) => holds.filter((hold) => args.where.resource.in.includes(hold.resource)).length,
    },
    householdPerson: { findMany: async () => [] },
    $transaction: async () => {
      order.push('transaction')
      throw new Error('simulated tax-data transaction failure')
    },
  } as unknown as PrismaService
}

/** No receipt objects to remove: the transaction fails before it would name any. */
const noFiles = { discardObjects: async () => {} }

describe('PrismaAccountDeletionRepository — crypto-shredding order', () => {
  it('destroys the receipt key before the tax-data transaction runs', async () => {
    const order: string[] = []
    const keys = new InMemoryUserKeyStore()
    await keys.createIfAbsent('user-del', { wrappedDek: 'v1.x', keyVersion: 1 })
    const originalDestroy = keys.destroy.bind(keys)
    keys.destroy = async (userId) => {
      order.push('shred')
      return originalDestroy(userId)
    }

    await expect(new PrismaAccountDeletionRepository(prismaStub([], order), keys, noFiles).deleteAccount('user-del')).rejects.toThrow(
      /simulated/,
    )

    expect(order).toEqual(['shred', 'transaction'])
    expect(await keys.find('user-del')).toBeNull()
  })

  it('keeps the key while tax data is under a legal hold', async () => {
    const keys = new InMemoryUserKeyStore()
    await keys.createIfAbsent('user-held', { wrappedDek: 'v1.x', keyVersion: 1 })

    await expect(new PrismaAccountDeletionRepository(prismaStub([{ resource: 'taxData', resourceId: null }], []), keys, noFiles).deleteAccount('user-held')).rejects.toThrow()

    expect(keys.destroyed).toEqual([])
    expect(await keys.find('user-held')).not.toBeNull()
  })

  it('keeps the key while a submitted version is held: its positions are encrypted under that key', async () => {
    const keys = new InMemoryUserKeyStore()
    await keys.createIfAbsent('user-filed', { wrappedDek: 'v1.x', keyVersion: 1 })
    const holds = [{ resource: 'filingVersion', resourceId: 'version-1' }]

    await expect(new PrismaAccountDeletionRepository(prismaStub(holds, []), keys, noFiles).deleteAccount('user-filed')).rejects.toThrow()

    expect(keys.destroyed).toEqual([])
    expect(await keys.find('user-filed')).not.toBeNull()
  })

  it('destroys the key when only a payment record is held: that row has no encrypted column', async () => {
    const keys = new InMemoryUserKeyStore()
    await keys.createIfAbsent('user-paid', { wrappedDek: 'v1.x', keyVersion: 1 })
    const holds = [{ resource: 'unlock', resourceId: 'unlock-1' }]

    await expect(new PrismaAccountDeletionRepository(prismaStub(holds, []), keys, noFiles).deleteAccount('user-paid')).rejects.toThrow(/simulated/)

    expect(await keys.find('user-paid')).toBeNull()
  })
})

describe('holds that keep the key', () => {
  it('names every row hold whose table has an encrypted column, and no other row hold', () => {
    expect([...KEY_KEEPING_HOLD_RESOURCES].sort()).toEqual(['filingVersion', 'profile', 'taxData'])
  })
})

describe('PrismaAccountDeletionRepository — receipt objects (ADR-0123)', () => {
  const committed = {
    deleted: { profile: true, account: true },
    retainedAnonymisedAuditRows: 0,
    retainedUnderLegalHold: 0,
    legalHolds: [],
    releasedObjectKeys: ['user-del/r1', 'user-del/r2'],
  }
  const committing = (order: string[]) =>
    ({
      legalHold: { count: async () => 0 },
      householdPerson: { findMany: async () => [] },
      user: { findUnique: () => Promise.resolve({ email: null }) },
      $transaction: async () => {
        order.push('transaction')
        return committed
      },
    }) as unknown as PrismaService

  it('removes the objects of the deleted files only after the transaction, and keeps their keys out of the answer', async () => {
    const order: string[] = []
    const files = { discardObjects: async (keys: readonly string[]) => void order.push(`discard ${keys.join(',')}`) }
    const result = await new PrismaAccountDeletionRepository(committing(order), new InMemoryUserKeyStore(), files).deleteAccount('user-del')
    expect(order).toEqual(['transaction', 'discard user-del/r1,user-del/r2'])
    expect(result).not.toHaveProperty('releasedObjectKeys')
    expect(result.deleted).toEqual({ profile: true, account: true })
  })

  it('removes no object when the transaction fails', async () => {
    const discarded: string[] = []
    const files = { discardObjects: async (keys: readonly string[]) => void discarded.push(...keys) }
    await expect(new PrismaAccountDeletionRepository(prismaStub([], []), new InMemoryUserKeyStore(), files).deleteAccount('user-del')).rejects.toThrow()
    expect(discarded).toEqual([])
  })
})
