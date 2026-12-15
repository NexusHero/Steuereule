import { SOLI_RATE } from '../math/tarif'
import { getTaxYearParameters } from '../math/tax-parameters'
import { asCents, centsFromEuro, floorRateCents, type Cents } from '../common/cents'
import type { ChurchMembership, ChurchTaxRange } from './church-tax'

export interface CapitalWithholdingInput {
  readonly year: number
  /** Kapitalerträge of the certificate, entered in full euros and expressed in cents; null while not recorded. */
  readonly incomeCent: Cents | null
  /** Kapitalertragsteuer the bank withheld, including cents; null while not recorded. */
  readonly withheldTaxCent: Cents | null
  readonly membership: ChurchMembership
  /** The church's rate where the Land is known (churchTaxRate); null without one. */
  readonly churchRate: ChurchTaxRange | null
  readonly jointAssessment: boolean
}

export interface CapitalWithholdingSuggestion {
  /** 5,5 % of the Kapitalertragsteuer; null without it. */
  readonly solidaritySurchargeCent: Cents | null
  /** The church's rate of the Kapitalertragsteuer; 0 without a church; null while the rate or the membership is open. */
  readonly churchTaxCent: Cents | null
  /** The Sparer-Pauschbetrag of the assessment type. */
  readonly allowanceCent: Cents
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
  const allowanceCent = centsFromEuro(input.jointAssessment ? parameters.lumpSums.saverJoint : parameters.lumpSums.saverSingle)
  const tax = input.withheldTaxCent
  const churchTaxCent = (() => {
    if (tax === null) return null
    if (input.membership.kind === 'none') return asCents(0)
    if (input.membership.kind !== 'member' || input.churchRate === null || input.churchRate.from !== input.churchRate.to) return null
    // Truncate fractions of a cent for the suggestion (e.g. § 5 DVO KiStG Hessen,
    // https://www.kirchenrecht-ekhn.de/document/19569). A recorded certificate always wins.
    return floorRateCents(tax, input.churchRate.from)
  })()
  // No income recorded counts as none: nothing to cover.
  const income = input.incomeCent ?? 0
  return {
    solidaritySurchargeCent: tax === null ? null : floorRateCents(tax, SOLI_RATE),
    churchTaxCent,
    allowanceCent,
    allowanceCoversIncome: income > 0 && income <= allowanceCent,
  }
}
