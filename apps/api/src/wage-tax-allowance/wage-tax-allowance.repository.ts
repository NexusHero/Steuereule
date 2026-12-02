import type { WageTaxAllowanceFilingObligation } from '@steuereule/core'

/** A Freibetrag of § 39a EStG the user applied for (#650); no amount, the app recomputes it. */
export interface WageTaxAllowanceRecordRow {
  id: string
  userId: string
  /** The first year it applies to. */
  taxYear: number
  /** The last year it holds (§ 39a Abs. 1 Satz 3 EStG: two calendar years). */
  validThroughYear: number
  /** § 46 Abs. 2 Nr. 4 EStG, as the core judged it when the user recorded the application. */
  mandatoryFiling: WageTaxAllowanceFilingObligation
  /** The day of the application, `YYYY-MM-DD`. */
  appliedOn: string
  createdAt: Date
}

export type WageTaxAllowanceRecordInput = Pick<WageTaxAllowanceRecordRow, 'taxYear' | 'validThroughYear' | 'mandatoryFiling' | 'appliedOn'>

export const WAGE_TAX_ALLOWANCE_REPOSITORY = Symbol('WAGE_TAX_ALLOWANCE_REPOSITORY')

export interface WageTaxAllowanceRepository {
  /** The record whose validity covers the year (first year ≤ year ≤ last year), the latest first year winning. */
  findCovering(userId: string, taxYear: number): Promise<WageTaxAllowanceRecordRow | null>
  /** Creates or replaces the record of that first year (unique per user and first year). */
  upsert(userId: string, input: WageTaxAllowanceRecordInput): Promise<WageTaxAllowanceRecordRow>
  /** Removes the record of that first year; false when there was none. */
  remove(userId: string, taxYear: number): Promise<boolean>
}

/** The day the app counts with: Berlin's calendar date, `YYYY-MM-DD`. Injected so tests can fix the day. */
export const WAGE_TAX_ALLOWANCE_TODAY = Symbol('WAGE_TAX_ALLOWANCE_TODAY')
export type TodayProvider = () => string
