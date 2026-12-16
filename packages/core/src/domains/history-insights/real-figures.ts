import { asCents, decimalRatio, WHOLE_EURO } from '../../common/cents'
import { toPercent } from '../../common/percent'
import type { Range } from '../../common/range'
import { isSupportedIncomeTaxYear } from '../../math/tarif'
import { tariffForCents } from '../../common/tariff-charge'
import type { HistoryValue } from '../year-history'

/**
 * A consumer price index by year (Destatis table 61111-0001, annual average). The data file satisfies this
 * interface; the pure functions take it as a parameter.
 */
export interface ConsumerPriceIndex {
  /** Table and publisher, shown with every real figure. */
  readonly source: string
  /** The newest year the table holds, final or not. */
  readonly dataYear: number
  /** The newest year whose index is final; later years are provisional and give no real figure. */
  readonly finalThroughYear: number
  /** Year → index value (any base; only ratios are used). */
  readonly index: Readonly<Record<number, number>>
}

export type RealValue =
  | { readonly tier: 'bescheid'; readonly value: number; readonly referenceYear: number }
  | { readonly tier: 'schaetzung'; readonly range: Range; readonly referenceYear: number }

const finalIndex = (cpi: ConsumerPriceIndex, year: number): number | null => {
  const value = cpi.index[year]
  return year <= cpi.finalThroughYear && value !== undefined && value > 0 ? value : null
}

/** @pure-helper the newest year with a final index: a lookup in the table, no tax rule */
export function realReferenceYear(cpi: ConsumerPriceIndex): number | null {
  const years = Object.keys(cpi.index).map(Number).filter((year) => finalIndex(cpi, year) !== null)
  return years.length === 0 ? null : Math.max(...years)
}

function indexAmount(amount: number, after: number, before: number) {
  const [a, b] = decimalRatio(after)
  const [c, d] = decimalRatio(before)
  const divisor = b * c * BigInt(WHOLE_EURO)
  const numerator = BigInt(amount) * a * d
  const rounded = numerator >= 0n ? (2n * numerator + divisor) / (2n * divisor) : -((-2n * numerator + divisor - 1n) / (2n * divisor))
  return asCents(Number(rounded) * WHOLE_EURO)
}

/**
 * A nominal figure in the prices of the newest year with a final index (ADR-0120). An exact figure stays
 * exact, an estimate stays a range; an open year or a year without a final index has no real figure.
 * @pure-helper a price conversion, no tax rule
 */
export function realValue(value: HistoryValue, year: number, cpi: ConsumerPriceIndex): RealValue | null {
  const reference = realReferenceYear(cpi)
  const own = finalIndex(cpi, year)
  if (reference === null || own === null || value.tier === 'offen') return null
  const adjust = (amount: number) => indexAmount(amount, cpi.index[reference]!, own)
  if (value.tier === 'bescheid') return { tier: 'bescheid', value: adjust(value.value), referenceYear: reference }
  return { tier: 'schaetzung', range: { from: adjust(value.range.from), to: adjust(value.range.to) }, referenceYear: reference }
}

export type ColdProgression =
  | {
      readonly kind: 'computed'
      /** The price change between the two years in %, two decimals. */
      readonly priceChange: number
      /** The old taxable income raised by the price change, taxed under the new tariff. */
      readonly taxAtNewTariff: number
      /** The old tax raised by the price change. */
      readonly taxRaised: number
      /** taxAtNewTariff − taxRaised: what the tariff took beyond the price change. */
      readonly amount: number
    }
  | { readonly kind: 'none'; readonly reason: 'veranlagungsart-gewechselt' | 'jahre-nicht-aufeinanderfolgend' | 'kein-index' | 'kein-tarif' }

/**
 * The cold progression between two consecutive Bescheid years (ADR-0120): the tax of the old taxable income
 * raised by the price change under the new tariff (§ 32a EStG), minus the old tax raised by the price change.
 */
export function coldProgression(input: {
  readonly previous: { readonly year: number; readonly taxableIncome: number; readonly filingType: 'einzel' | 'zusammen' }
  readonly current: { readonly year: number; readonly filingType: 'einzel' | 'zusammen' }
  readonly cpi: ConsumerPriceIndex
}): ColdProgression {
  const { previous, current, cpi } = input
  if (previous.filingType !== current.filingType) return { kind: 'none', reason: 'veranlagungsart-gewechselt' }
  if (current.year !== previous.year + 1) return { kind: 'none', reason: 'jahre-nicht-aufeinanderfolgend' }
  const before = finalIndex(cpi, previous.year)
  const after = finalIndex(cpi, current.year)
  if (before === null || after === null) return { kind: 'none', reason: 'kein-index' }
  if (!isSupportedIncomeTaxYear(previous.year) || !isSupportedIncomeTaxYear(current.year)) return { kind: 'none', reason: 'kein-tarif' }
  const tariffOf = (year: number) => tariffForCents(current.filingType, year)
  const growth = after / before
  const taxAtNewTariff = tariffOf(current.year)(indexAmount(previous.taxableIncome, after, before))
  const taxRaised = indexAmount(tariffOf(previous.year)(previous.taxableIncome), after, before)
  return { kind: 'computed', priceChange: toPercent(growth - 1), taxAtNewTariff, taxRaised, amount: taxAtNewTariff - taxRaised }
}
