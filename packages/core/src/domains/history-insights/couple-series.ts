import type { Range } from '../../common/range'

/**
 * The comparison of one Bescheid year as the engine computes it (`coupleComparison`); only what the series reads,
 * so this layer needs no import from the engine. The engine's type satisfies it.
 */
export type CoupleComparisonOfYear =
  | { readonly year: number; readonly status: 'gerechnet'; readonly filedAs: 'einzel' | 'zusammen'; readonly approximate: boolean; readonly jointSaving: number; readonly jointSavingRange: Range | null }
  | { readonly year: number; readonly status: 'unvollstaendig' | 'tarif-fehlt' }

export interface CoupleAdvantagePoint {
  readonly year: number
  readonly filedAs: 'einzel' | 'zusammen'
  readonly approximate: boolean
  /** Two single returns minus the joint one (positive: the joint return is cheaper). */
  readonly advantage: { readonly kind: 'exact'; readonly value: number } | { readonly kind: 'range'; readonly range: Range }
  /** `offen`: the range of an approximate joint Bescheid contains both outcomes. */
  readonly better: 'zusammen' | 'einzel' | 'gleich' | 'offen'
}

export interface CoupleAdvantageSeries {
  readonly points: readonly CoupleAdvantagePoint[]
  readonly unavailable: readonly { readonly year: number; readonly reason: 'unvollstaendig' | 'tarif-fehlt' }[]
}

function pointOf(c: Extract<CoupleComparisonOfYear, { status: 'gerechnet' }>): CoupleAdvantagePoint {
  const range = c.jointSavingRange
  const better: CoupleAdvantagePoint['better'] =
    range !== null
      ? range.from > 0 ? 'zusammen' : range.to < 0 ? 'einzel' : range.from === 0 && range.to === 0 ? 'gleich' : 'offen'
      : c.jointSaving > 0 ? 'zusammen' : c.jointSaving < 0 ? 'einzel' : 'gleich'
  return {
    year: c.year,
    filedAs: c.filedAs,
    approximate: c.approximate,
    advantage: range === null ? { kind: 'exact', value: c.jointSaving } : { kind: 'range', range: { ...range } },
    better,
  }
}

/**
 * The couple's advantage of the Veranlagungsart across the years (ADR-0120, ADR-0099 §6; § 26b, § 32a Abs. 5
 * EStG): the per-year comparisons arranged oldest first. No second calculation, only the order and the verdict.
 */
export function coupleAdvantageSeries(comparisons: readonly CoupleComparisonOfYear[]): CoupleAdvantageSeries {
  const sorted = [...comparisons].sort((a, b) => a.year - b.year)
  return {
    points: sorted.flatMap((c) => (c.status === 'gerechnet' ? [pointOf(c)] : [])),
    unavailable: sorted.flatMap((c) => (c.status === 'gerechnet' ? [] : [{ year: c.year, reason: c.status }])),
  }
}
