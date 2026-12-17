import { asCents, centsFromEuro, euroFromCents, shareHalfUp, type Cents } from '../common/cents'
import { getTaxYearParameters, type ReasonableBurdenParameters, type UnsupportedTaxYear } from '../math/tax-parameters'
import { isSupportedIncomeTaxYear, type IncomeTaxYear } from '../math/tarif'

export type BurdenFiling = 'einzel' | 'zusammen'
export type BurdenChildrenBracket = '0' | '1-2' | '3+'

/** § 33 Abs. 3 EStG, stufenweise nach BFH VI R 75/14. */
export interface ExtraordinaryBurdenInput {
  readonly year: number
  /** Gesamtbetrag der Einkünfte (GdE) in Euro. */
  readonly gdeEur: number
  /** Selbst getragene Krankheitskosten nach Kassen-Erstattung in Euro. */
  readonly expensesEur: number
  readonly filing: BurdenFiling
  /** Anzahl berücksichtigungsfähiger Kinder (optional falls childrenBracket genutzt wird). */
  readonly childrenCount?: number
  readonly childrenBracket?: BurdenChildrenBracket
}

export interface ExtraordinaryBurdenResult {
  readonly kind: 'known'
  readonly reasonableBurdenCents: number
  readonly reasonableBurdenEur: number
  readonly deductibleCents: number
  readonly deductibleEur: number
}

/**
 * § 33 Abs. 3 EStG: Kinderzahl aus der Interview-Antwort `kinder`.
 * `2 oder mehr` maps to `1-2` per Product Owner ruling because Minimal-Gate does not distinguish 2 from 3+.
 * Children recorded for the year know better: with three or more the rates for `3+` apply (ADR-0087).
 */
export function burdenChildrenBracket(kinderAnswer: string | undefined, recordedChildren = 0): BurdenChildrenBracket {
  if (recordedChildren >= 3) return '3+'
  if (recordedChildren >= 1) return '1-2'
  if (kinderAnswer === '1 Kind' || kinderAnswer === '2 oder mehr') return '1-2'
  return '0'
}

function resolveBracket(input: Pick<ExtraordinaryBurdenInput, 'childrenCount' | 'childrenBracket'>): BurdenChildrenBracket {
  if (input.childrenBracket !== undefined) return input.childrenBracket
  const count = input.childrenCount ?? 0
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('childrenCount must be a non-negative integer')
  }
  if (count >= 3) return '3+'
  if (count >= 1) return '1-2'
  return '0'
}

function ratesFor(
  params: ReasonableBurdenParameters,
  filing: BurdenFiling,
  bracket: BurdenChildrenBracket,
): readonly [number, number, number] {
  if (bracket === '3+') return params.rates.threeOrMoreChildren
  if (bracket === '1-2') return params.rates.oneOrTwoChildren
  return filing === 'zusammen' ? params.rates.jointNoChildren : params.rates.singleNoChildren
}

/**
 * § 33 Abs. 3 EStG (stufenweise nach BFH VI R 75/14): zumutbare Belastung and the deductible amount, with
 * the tiers of the year from the tax parameters. A year outside them has no figure (`unsupported-year`).
 */
export function calculateExtraordinaryBurden(input: ExtraordinaryBurdenInput & { readonly year: IncomeTaxYear }): ExtraordinaryBurdenResult
export function calculateExtraordinaryBurden(input: ExtraordinaryBurdenInput): ExtraordinaryBurdenResult | UnsupportedTaxYear
export function calculateExtraordinaryBurden(input: ExtraordinaryBurdenInput): ExtraordinaryBurdenResult | UnsupportedTaxYear {
  if (!Number.isFinite(input.gdeEur) || input.gdeEur < 0) {
    throw new RangeError('gdeEur must be a non-negative finite number')
  }
  if (!Number.isFinite(input.expensesEur) || input.expensesEur < 0) {
    throw new RangeError('expensesEur must be a non-negative finite number')
  }

  if (!isSupportedIncomeTaxYear(input.year)) return { kind: 'unsupported-year', year: input.year }
  const { reasonableBurdenCents, deductibleCents } = burdenInCents({
    ...input, year: input.year, gdeCents: centsFromEuro(input.gdeEur), expensesCents: centsFromEuro(input.expensesEur),
  })
  return {
    kind: 'known',
    reasonableBurdenCents,
    reasonableBurdenEur: euroFromCents(reasonableBurdenCents),
    deductibleCents,
    deductibleEur: euroFromCents(deductibleCents),
  }
}

/** § 33 Abs. 3 EStG, BFH VI R 75/14. Apply each marginal rate to its own tier, rounded to the nearest cent. */
export function burdenInCents(input: Pick<ExtraordinaryBurdenInput, 'filing' | 'childrenCount' | 'childrenBracket'> & {
  readonly year: IncomeTaxYear
  readonly gdeCents: Cents
  readonly expensesCents: Cents
}) {
  const { gdeCents, expensesCents } = input
  if (gdeCents < 0 || expensesCents < 0) throw new RangeError('Expected non-negative income and expenses')
  const params = getTaxYearParameters(input.year).reasonableBurden
  const [rate1, rate2, rate3] = ratesFor(params, input.filing, resolveBracket(input))

  const tier1LimitCents = centsFromEuro(params.tier1MaxGdeEur)
  const tier2LimitCents = centsFromEuro(params.tier2MaxGdeEur)
  const tier1Base = asCents(Math.min(gdeCents, tier1LimitCents))
  const tier2Base = asCents(Math.max(0, Math.min(gdeCents, tier2LimitCents) - tier1LimitCents))
  const tier3Base = asCents(Math.max(0, gdeCents - tier2LimitCents))
  const reasonableBurdenCents = asCents(
    shareHalfUp(tier1Base, rate1) + shareHalfUp(tier2Base, rate2) + shareHalfUp(tier3Base, rate3),
  )
  return { reasonableBurdenCents, deductibleCents: asCents(Math.max(0, expensesCents - reasonableBurdenCents)) }
}

/** § 33 EStG (ADR-0090). Subtract reimbursements per person before combining household expenses. */
export function netHealthExpensesCent(values: Readonly<Record<string, string | Cents | undefined>>): Cents {
  const billed = values['gesundheit-betrag']
  if (values['gesundheit-gate'] !== 'Ja' || typeof billed !== 'number') return asCents(0)
  const reimbursed = values['gesundheit-erstattung']
  return asCents(Math.max(0, billed - (typeof reimbursed === 'number' ? reimbursed : 0)))
}
