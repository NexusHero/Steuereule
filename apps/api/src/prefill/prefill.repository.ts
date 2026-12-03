import type { TaxOfficeReport } from '@steuereule/core'

export const PREFILL_REPOSITORY = Symbol('PREFILL_REPOSITORY')

export type PrefillAuthorizationStatus = 'beantragt' | 'aktiv'

export interface PrefillAuthorizationRecord {
  readonly status: PrefillAuthorizationStatus
  /** ISO yyyy-mm-dd. */
  readonly requestedOn: string | null
  readonly code: string | null
  readonly activatedAt: Date | null
  readonly lastRetrievedAt: Date | null
}

/** An account whose retrieval is set up, as the background run sees it: no code, no tax data. */
export interface ActivePrefillAuthorization {
  readonly userId: string
  readonly lastRetrievedAt: Date | null
}

/** The persistence seam of the Belegabruf (ADR-0121 rules 5 and 10). */
export interface PrefillRepository {
  findAuthorization(userId: string): Promise<PrefillAuthorizationRecord | null>
  saveAuthorization(userId: string, record: PrefillAuthorizationRecord): Promise<void>
  /**
   * Stores the reports read, replacing an older version of the same report; returns the ids of the reports that
   * are new or changed, so only those are compared with the masks again.
   */
  storeReports(userId: string, reports: readonly TaxOfficeReport[], retrievedAt: Date): Promise<string[]>
  listReports(userId: string, taxYear?: number): Promise<TaxOfficeReport[]>
  /** The tax years the account has filed, or recorded as done elsewhere: no retrieval writes into them. */
  closedYears(userId: string): Promise<number[]>
  /**
   * The background run over every account (system path, ADR-0121 rule 8): the next page of set-up retrievals after
   * `afterUserId`, ordered by account, at most `limit`.
   */
  listActiveAuthorizations(afterUserId: string | null, limit: number): Promise<ActivePrefillAuthorization[]>
  /** Ending the retrieval (ADR-0121 rule 12): the authorisation, the code and every report go. */
  deleteAll(userId: string): Promise<void>
}
