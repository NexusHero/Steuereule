import { sumEuroAmounts } from '../common/cents'
import {
  incomeTax,
  isSupportedIncomeTaxYear,
  kirchensteuer,
  solidaritaetszuschlagInCents,
  soliExemptionLimits,
  splittingTariff,
  type IncomeTaxYear,
  type ChurchTaxFactor,
} from '../math/tarif'

export type ProgressionClauseInput =
  | { readonly kind: 'keine' }
  | { readonly kind: 'lohnersatzleistungen'; readonly amount: number }
  | { readonly kind: 'nicht-angegeben' }

export type Uncertainty<Amount extends number = number> =
  | { readonly kind: 'bestimmt'; readonly upperLimit: Amount }
  | { readonly kind: 'unbestimmt'; readonly reason: 'progressionsvorbehalt-nicht-eingegeben' }

export type TariffComponent = 'einkommensteuer' | 'solidaritaetszuschlag' | 'kirchensteuer'

/** Herkunfts-Metadaten an beiden Zahlen. */
export interface ComparisonSource {
  readonly zveA: number
  readonly zveB: number
  readonly components: readonly TariffComponent[]
}

export type FilingTypeComparison =
  | {
      readonly statement: 'eindeutig'
      readonly recommendation: 'einzel' | 'zusammen'
      readonly single: number
      readonly joint: number
      readonly delta: number
      readonly uncertainty: Uncertainty
      readonly provenance: ComparisonSource
    }
  | {
      readonly statement: 'zu-knapp'
      readonly single: number
      readonly joint: number
      readonly delta: number
      readonly uncertainty: Uncertainty
      readonly provenance: ComparisonSource
    }
  | {
      readonly statement: 'unbestimmt'
      readonly single: number
      readonly joint: number
      readonly delta: number
      readonly uncertainty: Uncertainty
      readonly provenance: ComparisonSource
    }

export interface FilingTypeComparisonInput {
  readonly zveA: number
  readonly zveB: number
  readonly year: number
  readonly progressionClause: ProgressionClauseInput
  readonly churchTaxFactor?: ChurchTaxFactor
}

const MAX_MARGINAL_TAX_RATE = 0.45

export function progressionClauseLimit(pv: ProgressionClauseInput): Uncertainty {
  switch (pv.kind) {
    case 'keine':
      return { kind: 'bestimmt', upperLimit: 0 }
    case 'lohnersatzleistungen': {
      if (!Number.isFinite(pv.amount)) {
        throw new RangeError('lohnersatzleistungen betrag must be a finite number')
      }
      // A negative amount is repaid benefits (R 32b Abs. 3 Satz 2 EStR): it moves the rate down, bounded by its size.
      return { kind: 'bestimmt', upperLimit: Math.ceil(MAX_MARGINAL_TAX_RATE * Math.abs(pv.amount)) }
    }
    case 'nicht-angegeben':
      return { kind: 'unbestimmt', reason: 'progressionsvorbehalt-nicht-eingegeben' }
  }
}

function validate(input: FilingTypeComparisonInput): void {
  if (!Number.isFinite(input.zveA) || !Number.isFinite(input.zveB)) {
    throw new RangeError('zvE must be a finite number')
  }
  if (input.zveA < 0 || input.zveB < 0) {
    throw new RangeError('zvE must not be negative')
  }
}

export function filingTypeComparison(input: FilingTypeComparisonInput): FilingTypeComparison {
  validate(input)
  const { zveA, zveB, progressionClause } = input
  if (!isSupportedIncomeTaxYear(input.year)) {
    throw new RangeError(`Unsupported tax year for §32a EStG: ${input.year}`)
  }
  const year: IncomeTaxYear = input.year
  const factor = input.churchTaxFactor ?? 0

  const exemptionLimits = soliExemptionLimits(year)
  const incomeTaxA = incomeTax(zveA, year)
  const incomeTaxB = incomeTax(zveB, year)
  const incomeTaxSeparate = incomeTaxA + incomeTaxB
  const incomeTaxJoint = splittingTariff(zveA, zveB, year)

  // § 4 SolZG: the Soli keeps its cents; summed in cents.
  const soliSeparate = (solidaritaetszuschlagInCents(incomeTaxA, exemptionLimits.single) + solidaritaetszuschlagInCents(incomeTaxB, exemptionLimits.single)) / 100
  const soliJoint = solidaritaetszuschlagInCents(incomeTaxJoint, exemptionLimits.joint) / 100

  const churchTaxSeparate = sumEuroAmounts(kirchensteuer(incomeTaxA, factor), kirchensteuer(incomeTaxB, factor))
  const churchTaxJoint = kirchensteuer(incomeTaxJoint, factor)

  const single = sumEuroAmounts(incomeTaxSeparate, soliSeparate, churchTaxSeparate)
  const joint = sumEuroAmounts(incomeTaxJoint, soliJoint, churchTaxJoint)
  const delta = sumEuroAmounts(joint, -single)

  const components: TariffComponent[] = factor === 0 ? ['einkommensteuer', 'solidaritaetszuschlag'] : ['einkommensteuer', 'solidaritaetszuschlag', 'kirchensteuer']
  const provenance: ComparisonSource = { zveA: Math.floor(zveA), zveB: Math.floor(zveB), components }

  const uncertainty = progressionClauseLimit(progressionClause)

  if (uncertainty.kind === 'unbestimmt') {
    return { statement: 'unbestimmt', single, joint, delta, uncertainty, provenance }
  }
  if (Math.abs(delta) > uncertainty.upperLimit) {
    return { statement: 'eindeutig', recommendation: delta < 0 ? 'zusammen' : 'einzel', single, joint, delta, uncertainty, provenance }
  }
  return { statement: 'zu-knapp', single, joint, delta, uncertainty, provenance }
}
