import { CONSUMER_PRICE_INDEX, WORK_EXPENSE_AVERAGES, type ConsumerPriceIndex, type GrossWageClassAverages } from '@steuereule/core'

/**
 * The two reference tables of the insights across the years (ADR-0120). Both are parameters of the pure functions in
 * the core, so a test can pass its own; a missing table gives no real figure and no comparison, never an invented one.
 */
export interface HistoryReferenceData {
  /** Destatis table 61111-0001, annual average. */
  readonly consumerPriceIndex: ConsumerPriceIndex | null
  /** Destatis table 73111-08 (work expenses by gross wage). */
  readonly workExpenseAverages: GrossWageClassAverages | null
}

export const HISTORY_REFERENCE_DATA = Symbol('HISTORY_REFERENCE_DATA')

/** The published tables, as the app serves them. */
export const PUBLISHED_HISTORY_REFERENCE_DATA: HistoryReferenceData = { consumerPriceIndex: CONSUMER_PRICE_INDEX, workExpenseAverages: WORK_EXPENSE_AVERAGES }

/** No table: for tests of the parts that do not depend on them. */
export const NO_HISTORY_REFERENCE_DATA: HistoryReferenceData = { consumerPriceIndex: null, workExpenseAverages: null }
