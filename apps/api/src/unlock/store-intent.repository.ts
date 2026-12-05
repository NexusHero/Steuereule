import type { UnlockTier } from './unlock.repository.js'

export const STORE_INTENT_REPOSITORY = Symbol('STORE_INTENT_REPOSITORY')

export interface StoreIntent {
  readonly id: string
  readonly userId: string
  readonly taxYear: number
  readonly tier: UnlockTier
  /** The store transaction bound to it, once a purchase paid it. */
  readonly transactionRef: string | null
}

/** A transaction pays one intent only: the one it is bound to, or none. */
export class StoreTransactionBoundError extends Error {
  constructor() {
    super('The store transaction is bound to another purchase intent.')
    this.name = 'StoreTransactionBoundError'
  }
}

/** The purchases the app announced before it opened the store sheet (ADR-0122 rules 7-8). */
export interface StoreIntentRepository {
  /** The newest intent of the account for the year and tier that no transaction paid yet, if any. */
  findOpen(userId: string, taxYear: number, tier: UnlockTier): Promise<StoreIntent | null>
  create(userId: string, taxYear: number, tier: UnlockTier): Promise<StoreIntent>
  /** The account's own intent; another account's is not found. */
  find(userId: string, id: string): Promise<StoreIntent | null>
  /**
   * Binds the transaction to the intent. The same transaction again is fine; a transaction another intent holds, or an
   * intent another transaction paid, throws `StoreTransactionBoundError`.
   */
  bind(userId: string, id: string, transactionRef: string): Promise<void>
}
