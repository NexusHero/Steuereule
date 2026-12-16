import type { Cents, Range, TradeTaxCreditBasis } from '@steuereule/core'

/** What the Günstigerprüfung reads of the household's estimate: the taxable income, the § 32b income, the § 35 facts, and whether it is joint. */
export type HouseholdEstimateState =
  | {
      readonly kind: 'spanne'
      readonly taxableIncome: Range<Cents>
      readonly jointAssessment?: boolean
      readonly breakdown?: { readonly progressionIncomeEur?: Cents }
      readonly business?: { readonly tradeTaxCreditBasis?: TradeTaxCreditBasis<Cents> | undefined }
    }
  | { readonly kind: 'offen'; readonly missing: readonly string[] }
  | { readonly kind: 'nicht-moeglich'; readonly reason: string }

/**
 * The Cockpit estimate of the household. CapitalModule owns this port; the estimate's side binds it
 * (TaxEstimatePortsModule), because the estimate itself reads the capital records.
 */
export const HOUSEHOLD_ESTIMATE = Symbol('HOUSEHOLD_ESTIMATE')
export interface HouseholdEstimate {
  getState(userId: string, taxYear: number): Promise<HouseholdEstimateState>
}
