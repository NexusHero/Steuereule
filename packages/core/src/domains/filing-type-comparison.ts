import { tariffChargeCents } from '../common/tariff-charge'
import { asCents, centsFromEuro, euroFromCents, floorShare, floorToUnit, FULL_PERCENT, WHOLE_EURO, type Cents } from '../common/cents'
import {
  isSupportedIncomeTaxYear,
  type IncomeTaxYear,
  type ChurchTaxFactor,
} from '../math/tarif'

export type ProgressionClauseInput<Amount extends number = number> =
  | { readonly kind: 'keine' }
  | { readonly kind: 'lohnersatzleistungen'; readonly amount: Amount }
  | { readonly kind: 'nicht-angegeben' }

export type Uncertainty<Amount extends number = number> =
  | { readonly kind: 'bestimmt'; readonly upperLimit: Amount }
  | { readonly kind: 'unbestimmt'; readonly reason: 'progressionsvorbehalt-nicht-eingegeben' }

export type TariffComponent = 'einkommensteuer' | 'solidaritaetszuschlag' | 'kirchensteuer'

/** Herkunfts-Metadaten an beiden Zahlen. */
export interface ComparisonSource<Amount extends number = number> {
  readonly zveA: Amount
  readonly zveB: Amount
  readonly jointZve?: Amount
  readonly components: readonly TariffComponent[]
}

export type FilingTypeComparison<Amount extends number = number> =
  | {
      readonly statement: 'eindeutig'
      readonly recommendation: 'einzel' | 'zusammen'
      readonly single: Amount
      readonly joint: Amount
      readonly delta: Amount
      readonly uncertainty: Uncertainty<Amount>
      readonly provenance: ComparisonSource<Amount>
    }
  | {
      readonly statement: 'zu-knapp'
      readonly single: Amount
      readonly joint: Amount
      readonly delta: Amount
      readonly uncertainty: Uncertainty<Amount>
      readonly provenance: ComparisonSource<Amount>
    }
  | {
      readonly statement: 'unbestimmt'
      readonly single: Amount
      readonly joint: Amount
      readonly delta: Amount
      readonly uncertainty: Uncertainty<Amount>
      readonly provenance: ComparisonSource<Amount>
    }

export interface FilingTypeComparisonInput<Amount extends number = number> {
  readonly zveA: Amount
  readonly zveB: Amount
  readonly year: number
  readonly progressionClause: ProgressionClauseInput<Amount>
  readonly churchTaxFactor?: ChurchTaxFactor
}

function toMinorClause(input: ProgressionClauseInput): ProgressionClauseInput<Cents> {
  return input.kind === 'lohnersatzleistungen' ? { ...input, amount: centsFromEuro(input.amount) } : input
}

/** § 32b EStG. Bound a change of rate by 45% of the absolute benefits, up to the next whole euro. */
function limitInCents(pv: ProgressionClauseInput<Cents>): Uncertainty<Cents> {
  switch (pv.kind) {
    case 'keine':
      return { kind: 'bestimmt', upperLimit: asCents(0) }
    case 'lohnersatzleistungen': {
      const bound = floorShare(asCents(-Math.abs(pv.amount)), 45, FULL_PERCENT, WHOLE_EURO)
      return { kind: 'bestimmt', upperLimit: asCents(0 - bound) }
    }
    case 'nicht-angegeben':
      return { kind: 'unbestimmt', reason: 'progressionsvorbehalt-nicht-eingegeben' }
  }
}

function displayLimit(limit: Uncertainty<Cents>): Uncertainty {
  return limit.kind === 'bestimmt' ? { ...limit, upperLimit: euroFromCents(limit.upperLimit) } : limit
}

export function progressionClauseLimit(pv: ProgressionClauseInput): Uncertainty {
  return displayLimit(limitInCents(toMinorClause(pv)))
}

/** § 32a EStG. Only the statutory tariff arguments and results are whole euros.
 * The signed loss offset can make the joint base smaller than the sum of the two separate bases.
 * Without a distinct joint base, sum both before halving. Floor the separate bases independently. */
export function filingTypeComparisonInCents(input: FilingTypeComparisonInput<Cents> & { readonly jointZve?: Cents }): FilingTypeComparison<Cents> {
  const { zveA, zveB, progressionClause } = input
  if (asCents(zveA) < 0 || asCents(zveB) < 0) throw new RangeError('zvE must not be negative')
  if (!isSupportedIncomeTaxYear(input.year)) throw new RangeError(`Unsupported tax year for §32a EStG: ${input.year}`)
  const year: IncomeTaxYear = input.year
  const factor = input.churchTaxFactor ?? 0
  const baseA = floorToUnit(zveA, WHOLE_EURO)
  const baseB = floorToUnit(zveB, WHOLE_EURO)
  const single = asCents(tariffChargeCents(baseA, year, 'single', factor) + tariffChargeCents(baseB, year, 'single', factor))
  const jointBase = asCents(input.jointZve ?? zveA + zveB)
  const joint = tariffChargeCents(jointBase, year, 'joint', factor)
  const delta = asCents(joint - single)
  const components: TariffComponent[] = factor === 0 ? ['einkommensteuer', 'solidaritaetszuschlag'] : ['einkommensteuer', 'solidaritaetszuschlag', 'kirchensteuer']
  const provenance = { zveA: baseA, zveB: baseB, ...(input.jointZve !== undefined ? { jointZve: jointBase } : {}), components }
  const uncertainty = limitInCents(progressionClause)

  if (uncertainty.kind === 'unbestimmt') {
    return { statement: 'unbestimmt', single, joint, delta, uncertainty, provenance }
  }
  if (Math.abs(delta) > uncertainty.upperLimit) {
    return { statement: 'eindeutig', recommendation: delta < 0 ? 'zusammen' : 'einzel', single, joint, delta, uncertainty, provenance }
  }
  return { statement: 'zu-knapp', single, joint, delta, uncertainty, provenance }
}

/** @pure-helper Major-unit compatibility for callers of the published core API. */
export function filingTypeComparison(input: FilingTypeComparisonInput): FilingTypeComparison {
  const result = filingTypeComparisonInCents({
    ...input, zveA: centsFromEuro(input.zveA), zveB: centsFromEuro(input.zveB),
    progressionClause: toMinorClause(input.progressionClause),
  })
  const { zveA, zveB, components } = result.provenance
  return {
    ...result,
    single: euroFromCents(result.single), joint: euroFromCents(result.joint), delta: euroFromCents(result.delta),
    uncertainty: displayLimit(result.uncertainty),
    provenance: { zveA: euroFromCents(zveA), zveB: euroFromCents(zveB), components },
  }
}
