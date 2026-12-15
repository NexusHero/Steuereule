import { asCents, euroFromCents, sumEuroAmounts, type Cents } from '../../common/cents'
import type { Range } from '../../common/range'
import type { HistoryValue } from '../year-history'

export interface BalanceYear {
  readonly year: number
  readonly incomeTax: HistoryValue
  /** Positive = Erstattung, negative = Nachzahlung. */
  readonly refund: HistoryValue
}

/** What the owl's confirmed draft was worth when the user confirmed it, as the server computed it. */
export interface OwlEffectEntry {
  readonly year: number
  readonly fieldKey: string
  /** The change of the refund in euros by the app's own estimate, at its lower and at its upper end; positive = more refund. */
  readonly effectFromCent: Cents
  readonly effectToCent: Cents
  /** The day of the confirmation, `YYYY-MM-DD`. */
  readonly day: string
}

export interface TaxBalance {
  readonly incomeTaxAssessed: { readonly sum: number; readonly years: readonly number[] }
  readonly incomeTaxEstimated: { readonly range: Range; readonly years: readonly number[] } | null
  readonly refundsReceived: { readonly sum: number; readonly years: readonly number[] }
  readonly backPayments: { readonly sum: number; readonly years: readonly number[] }
  /** Years with neither a Bescheid nor an estimate: they are in no sum. */
  readonly yearsWithoutFigures: readonly number[]
  /** The owl's effect since the first confirmed draft; null before the first one. */
  readonly owl: { readonly since: string; readonly sum: Range; readonly count: number } | null
}

// The history DTO still presents euros. Sum recorded effects as integer cents before projecting the result.
const effectTotal = (amounts: readonly Cents[]) => euroFromCents(amounts.reduce((a, b) => asCents(a + b), asCents(0)))
const sum = (values: readonly number[]): number => sumEuroAmounts(...values)

/**
 * The balance over all years (ADR-0120): income tax (§ 36 Abs. 1 EStG: the tax is assessed per year) by Bescheid
 * (exact) and by estimate (a range) apart, refunds received and back payments from Bescheide, and the owl's
 * recorded effect. An estimate is never added to an exact sum.
 */
export function taxBalance(years: readonly BalanceYear[], owlEffects: readonly OwlEffectEntry[]): TaxBalance {
  const assessed = years.filter((y) => y.incomeTax.tier === 'bescheid')
  const estimated = years.flatMap((y) => (y.incomeTax.tier === 'schaetzung' ? [{ year: y.year, range: y.incomeTax.range }] : []))
  const refunds = years.flatMap((y) => (y.refund.tier === 'bescheid' ? [{ year: y.year, value: y.refund.value }] : []))
  // ISO days (YYYY-MM-DD) compare as strings in calendar order.
  const firstDay = owlEffects.reduce<string | null>((first, e) => (first === null || e.day < first ? e.day : first), null)
  return {
    incomeTaxAssessed: { sum: sum(assessed.map((y) => (y.incomeTax.tier === 'bescheid' ? y.incomeTax.value : 0))), years: assessed.map((y) => y.year) },
    incomeTaxEstimated: estimated.length === 0 ? null : { range: { from: sum(estimated.map((y) => y.range.from)), to: sum(estimated.map((y) => y.range.to)) }, years: estimated.map((y) => y.year) },
    refundsReceived: { sum: sum(refunds.filter((r) => r.value > 0).map((r) => r.value)), years: refunds.filter((r) => r.value > 0).map((r) => r.year) },
    backPayments: { sum: sum(refunds.filter((r) => r.value < 0).map((r) => -r.value)), years: refunds.filter((r) => r.value < 0).map((r) => r.year) },
    yearsWithoutFigures: years.filter((y) => y.incomeTax.tier === 'offen' && y.refund.tier === 'offen').map((y) => y.year),
    owl: firstDay === null ? null : { since: firstDay, sum: { from: effectTotal(owlEffects.map((e) => e.effectFromCent)), to: effectTotal(owlEffects.map((e) => e.effectToCent)) }, count: owlEffects.length },
  }
}
