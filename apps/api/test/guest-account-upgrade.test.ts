// The guest→account takeover and its receipts (API-20). A receipt's row and its file move together or not at
// all: the bytes are encrypted for their owner, so a row that moved without its file is a receipt nobody can
// open. Against an in-memory client whose transactions roll back; the real tables run in
// account-lifecycle.integration.test.ts.
import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { createGuestTakeoverStep, upgradeGuestToAccount, type ReceiptFileMover } from '../src/auth/guest-account-upgrade.prisma.js'
import { signGuestSession } from '../src/auth/guest-session.js'
import type { PreparedReceiptMove } from '../src/storage/storage.port.js'
import { GUEST_SESSION_COOKIE } from '../src/auth/user-context.guard.js'

interface State {
  receipts: Record<string, string>
  files: Record<string, string>
}

function fakeDatabase(initial: State) {
  let state = structuredClone(initial)
  /** The old objects the takeover handed back for removal, only ever after a committed move. */
  const discarded: string[] = []
  const failRowUpdateOf = new Set<string>()
  const empty = { count: async () => 0, updateMany: async () => ({ count: 0 }), findMany: async () => [], create: async () => ({}) }
  const receipt = {
    findMany: async ({ where }: { where: { userId: string; id?: string } }) =>
      Object.keys(state.receipts)
        .filter((id) => state.receipts[id] === where.userId && (where.id === undefined || where.id === id))
        .sort()
        .map((id) => ({ id })),
    // The re-keying move (ADR-0110) writes each receipt back with its new owner.
    update: async ({ where, data }: { where: { id: string }; data: { userId: string } }) => {
      if (failRowUpdateOf.has(where.id)) throw new Error('database unavailable')
      state.receipts[where.id] = data.userId
      return { id: where.id }
    },
    updateMany: async ({ where, data }: { where: { id: string; userId: string }; data: { userId: string } }) => {
      if (failRowUpdateOf.has(where.id)) throw new Error('database unavailable')
      if (state.receipts[where.id] !== where.userId) return { count: 0 }
      state.receipts[where.id] = data.userId
      return { count: 1 }
    },
  }
  const client: unknown = new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === 'receipt') return receipt
        if (prop === '$transaction') {
          return async (work: (tx: unknown) => Promise<unknown>) => {
            const before = structuredClone(state)
            try {
              return await work(client)
            } catch (error) {
              state = before
              throw error
            }
          }
        }
        return empty
      },
    },
  )
  /** As the storage adapter: the new object is written before the transaction, the row switched inside it. */
  const mover = (failing: ReadonlySet<string> = new Set()): ReceiptFileMover => ({
    prepareMove: async (from, to, receiptId) => {
      if (failing.has(receiptId)) throw new Error('the file cannot be decrypted')
      if (state.files[receiptId] !== from) return null
      return { receiptId, fromUserId: from, fromObjectKey: `${from}/${receiptId}`, toObjectKey: `${to}/${receiptId}`, row: { userId: to } as PreparedReceiptMove['row'] }
    },
    commitMove: async (prepared) => {
      if (state.files[prepared.receiptId] !== prepared.fromUserId) return false
      state.files[prepared.receiptId] = prepared.row.userId
      return true
    },
    discardObjects: async (keys) => void discarded.push(...keys),
  })
  return { prisma: client as PrismaClient, mover, failRowUpdateOf, state: () => state, discarded }
}

const GUEST = 'guest-1'
const ACCOUNT = 'account-1'
const twoReceipts = (): State => ({ receipts: { r1: GUEST, r2: GUEST }, files: { r1: GUEST, r2: GUEST } })

describe('guest takeover: receipts', () => {
  it('moves each receipt with its file', async () => {
    const db = fakeDatabase(twoReceipts())
    await expect(upgradeGuestToAccount(db.prisma, GUEST, ACCOUNT, db.mover())).resolves.toEqual({ complete: true, receiptsLeftBehind: [] })
    expect(db.state()).toEqual({ receipts: { r1: ACCOUNT, r2: ACCOUNT }, files: { r1: ACCOUNT, r2: ACCOUNT } })
    expect(db.discarded).toEqual([`${GUEST}/r1`, `${GUEST}/r2`])
  })

  it('a receipt whose file cannot be stored for the account stays with the guest as a whole, and the takeover says so', async () => {
    const db = fakeDatabase(twoReceipts())
    const result = await upgradeGuestToAccount(db.prisma, GUEST, ACCOUNT, db.mover(new Set(['r2'])))
    expect(result).toEqual({ complete: false, receiptsLeftBehind: ['r2'] })
    expect(db.state()).toEqual({ receipts: { r1: ACCOUNT, r2: GUEST }, files: { r1: ACCOUNT, r2: GUEST } })
  })

  it('a row that cannot move takes its file back with it', async () => {
    const db = fakeDatabase(twoReceipts())
    db.failRowUpdateOf.add('r1')
    const result = await upgradeGuestToAccount(db.prisma, GUEST, ACCOUNT, db.mover())
    expect(result.receiptsLeftBehind).toEqual(['r1'])
    expect(db.state()).toEqual({ receipts: { r1: GUEST, r2: ACCOUNT }, files: { r1: GUEST, r2: ACCOUNT } })
    // Only the committed move hands back the guest's object; the rolled-back one keeps it, and its prepared
    // object is left to the orphan sweep (the commit's outcome is not known for certain after an error).
    expect(db.discarded).toEqual([`${GUEST}/r2`])
  })

  it('a takeover that finds the file moved by another one at the same time discards its own new object', async () => {
    const db = fakeDatabase({ receipts: { r1: GUEST }, files: { r1: GUEST } })
    const racing = db.mover()
    const mover: ReceiptFileMover = {
      ...racing,
      // Between this takeover's preparation and its switch, another one moves the receipt and its file.
      prepareMove: async (from, to, receiptId) => {
        const prepared = await racing.prepareMove(from, to, receiptId)
        db.state().files[receiptId] = to
        db.state().receipts[receiptId] = to
        return prepared
      },
    }
    await expect(upgradeGuestToAccount(db.prisma, GUEST, ACCOUNT, mover)).resolves.toEqual({ complete: true, receiptsLeftBehind: [] })
    expect(db.state()).toEqual({ receipts: { r1: ACCOUNT }, files: { r1: ACCOUNT } })
    expect(db.discarded).toEqual([`${ACCOUNT}/r1`])
  })

  it('running it again moves what was left', async () => {
    const db = fakeDatabase(twoReceipts())
    await upgradeGuestToAccount(db.prisma, GUEST, ACCOUNT, db.mover(new Set(['r2'])))
    await expect(upgradeGuestToAccount(db.prisma, GUEST, ACCOUNT, db.mover())).resolves.toMatchObject({ complete: true })
    expect(db.state()).toEqual({ receipts: { r1: ACCOUNT, r2: ACCOUNT }, files: { r1: ACCOUNT, r2: ACCOUNT } })
  })
})

describe('guest takeover: the sign-in step', () => {
  const secret = 'guest-takeover-test-secret-0123456789abcdef'
  const context = () => {
    const setCookie = vi.fn()
    const getCookie = (name: string) => (name === GUEST_SESSION_COOKIE ? signGuestSession(GUEST, secret) : undefined)
    return { setCookie, context: { getCookie, setCookie } }
  }

  it('keeps the guest cookie and reports it while receipts are left, and clears it once the takeover is complete', async () => {
    vi.stubEnv('GUEST_SESSION_SECRET', secret)
    try {
      const db = fakeDatabase(twoReceipts())
      const incomplete = vi.fn()
      const first = context()
      await createGuestTakeoverStep(db.prisma, db.mover(new Set(['r2'])), incomplete)(ACCOUNT, first.context)
      expect(first.setCookie).not.toHaveBeenCalled()
      expect(incomplete).toHaveBeenCalledWith({ complete: false, receiptsLeftBehind: ['r2'] })

      const second = context()
      await createGuestTakeoverStep(db.prisma, db.mover(), incomplete)(ACCOUNT, second.context)
      expect(second.setCookie).toHaveBeenCalledWith(GUEST_SESSION_COOKIE, '', { maxAge: 0, path: '/' })
      expect(incomplete).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
