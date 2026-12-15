import { SOLI_RATE } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
import { centsFromEuro, euroFromCents, floorRateCents, shareHalfUp } from '../common/cents'
import type { ChurchMembership, ChurchTaxRange } from './church-tax'

export interface CapitalWithholdingInput {
  readonly year: number
  /** Kapitalerträge of the certificate, whole euros; null while not recorded. */
  readonly incomeEur: number | null
  /** Kapitalertragsteuer the bank withheld, including cents; null while not recorded. */
  readonly withheldTaxEur: number | null
  readonly membership: ChurchMembership
  /** The church's rate where the Land is known (churchTaxRate); null without one. */
  readonly churchRate: ChurchTaxRange | null
  readonly jointAssessment: boolean
}

export interface CapitalWithholdingSuggestion {
  /** 5,5 % of the Kapitalertragsteuer; null without it. */
  readonly solidaritySurchargeEur: number | null
  /** The church's rate of the Kapitalertragsteuer; 0 without a church; null while the rate or the membership is open. */
  readonly churchTaxEur: number | null
  /** The Sparer-Pauschbetrag of the assessment type. */
  readonly allowanceEur: number
  /** The income fits in the Sparer-Pauschbetrag: with a Freistellungsauftrag over it, the bank withheld nothing. */
  readonly allowanceCoversIncome: boolean
}

/**
 * What the bank's withholding fixes once the certificate's Kapitalertragsteuer is known.
 * Solidaritätszuschlag: 5,5 % of the Kapitalertragsteuer, without the Freigrenze of the assessed tax (§ 3 Abs. 1 Nr. 5,
 * Abs. 3, § 4 Satz 1 SolZG 1995). Kirchensteuer: the church's rate of the Kapitalertragsteuer, which is already the amount
 * reduced for it (§ 51a Abs. 2b and 2c EStG, § 32d Abs. 1 Satz 4 EStG). Freistellungsauftrag up to the Sparer-Pauschbetrag
 * (§ 44a Abs. 1 Satz 1 Nr. 1, Abs. 2 Satz 1 Nr. 1, § 20 Abs. 9 EStG). These are suggestions only. Use the certificate's actual amounts whenever available.
 */
export function capitalWithholdingSuggestion(input: CapitalWithholdingInput): CapitalWithholdingSuggestion {
  const parameters = getTaxYearParameters(input.year)
  const allowanceEur = input.jointAssessment ? parameters.lumpSums.saverJoint : parameters.lumpSums.saverSingle
  const tax = input.withheldTaxEur
  const churchTaxEur = (() => {
    if (tax === null) return null
    if (input.membership.kind === 'none') return 0
    if (input.membership.kind !== 'member' || input.churchRate === null || input.churchRate.from !== input.churchRate.to) return null
    return euroFromCents(shareHalfUp(centsFromEuro(tax), input.churchRate.from))
  })()
  // No income recorded counts as none: nothing to cover.
  const income = input.incomeEur ?? 0
  return {
    solidaritySurchargeEur: tax === null ? null : euroFromCents(floorRateCents(centsFromEuro(tax), SOLI_RATE)),
    churchTaxEur,
    allowanceEur,
    allowanceCoversIncome: income > 0 && income <= allowanceEur,
  }
}
