import type { ConsumerPriceIndex, GrossWageClassAverages } from '@steuereule/core'

/**
 * The two reference tables of the insights across the years (ADR-0120). Both are parameters of the pure functions in
 * the core; the data files that satisfy them are wired in here. A table that is not wired gives no real figure and
 * no comparison, never an invented one.
 */
export interface HistoryReferenceData {
  /** Destatis table 61111-0001, annual average; null until the sourced table is wired in. */
  readonly consumerPriceIndex: ConsumerPriceIndex | null
  /** Destatis table 73111-08 (work expenses by gross wage); null until the sourced table is wired in. */
  readonly workExpenseAverages: GrossWageClassAverages | null
}

export const HISTORY_REFERENCE_DATA = Symbol('HISTORY_REFERENCE_DATA')

/** What is wired today: nothing. */
export const NO_HISTORY_REFERENCE_DATA: HistoryReferenceData = { consumerPriceIndex: null, workExpenseAverages: null }
