import type { Cents, EstimateChurchTax, EstimateCounts, TaxEstimate } from '@steuereule/core'

export type TaxEstimateStatus =
  | (Omit<Extract<EstimateCounts<TaxEstimate>, { kind: 'spanne' }>, 'churchTax'> & {
      /** True when church tax applies but is not part of the result (kept for the cockpit hint). */
      readonly churchTaxOpen: boolean
      readonly churchTax?: EstimateChurchTax<Cents>
      readonly jointAssessment?: boolean
      readonly laterAmounts?: number
      /** Income tax prepayments of the year (§ 37 EStG), already part of the result (ADR-0081). */
      readonly prepayments?: Cents
      /** Used only for the illustrative split, never to change the joint assessment. */
      readonly rentalShareACents?: Cents
    })
  | { readonly kind: 'offen'; readonly missing: readonly string[] }
  | { readonly kind: 'nicht-moeglich'; readonly reason: string }
