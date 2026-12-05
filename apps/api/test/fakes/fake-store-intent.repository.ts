import { StoreTransactionBoundError, type StoreIntent, type StoreIntentRepository } from '../../src/unlock/store-intent.repository.js'
import type { UnlockTier } from '../../src/unlock/unlock.repository.js'

type Row = { -readonly [K in keyof StoreIntent]: StoreIntent[K] }

/** In-memory twin of PrismaStoreIntentRepository, honouring the unique transaction reference. */
export class FakeStoreIntentRepository implements StoreIntentRepository {
  rows: Row[] = []
  private counter = 0

  async findOpen(userId: string, taxYear: number, tier: UnlockTier): Promise<StoreIntent | null> {
    const open = this.rows.filter((r) => r.userId === userId && r.taxYear === taxYear && r.tier === tier && r.transactionRef === null)
    return open.at(-1) ?? null
  }

  async create(userId: string, taxYear: number, tier: UnlockTier): Promise<StoreIntent> {
    this.counter += 1
    const row: Row = { id: `00000000-0000-4000-8000-${String(this.counter).padStart(12, '0')}`, userId, taxYear, tier, transactionRef: null }
    this.rows.push(row)
    return row
  }

  async find(userId: string, id: string): Promise<StoreIntent | null> {
    return this.rows.find((r) => r.userId === userId && r.id === id) ?? null
  }

  async bind(userId: string, id: string, transactionRef: string): Promise<void> {
    const row = this.rows.find((r) => r.userId === userId && r.id === id)
    if (!row) throw new StoreTransactionBoundError()
    if (row.transactionRef === transactionRef) return
    if (row.transactionRef !== null || this.rows.some((r) => r.transactionRef === transactionRef)) throw new StoreTransactionBoundError()
    row.transactionRef = transactionRef
  }
}
