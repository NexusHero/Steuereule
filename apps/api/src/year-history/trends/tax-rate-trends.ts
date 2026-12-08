import {
  coldProgression,
  realReferenceYear,
  realValue,
  taxRateSplit,
  type ColdProgression,
  type ConsumerPriceIndex,
  type RealValue,
  type TaxRateSplit,
  type TaxRateYear,
  type YearHistoryEntry,
} from '@steuereule/core'
import type { GatheredYear } from '../year-history.service.js'

export interface TaxRateTrend {
  readonly year: number
  readonly split: TaxRateSplit
}

export interface RealYear {
  readonly year: number
  readonly brutto: RealValue | null
  readonly netto: RealValue | null
  /** Each person's net wage (ADR-0126 §3); B null without a second person. */
  readonly nettoA: RealValue | null
  readonly nettoB: RealValue | null
}

export interface RealFigures {
  readonly source: string
  readonly dataYear: number
  /** The year whose prices the figures are in. */
  readonly referenceYear: number
  readonly years: readonly RealYear[]
}

export interface ColdProgressionTrend {
  readonly year: number
  readonly result: ColdProgression
}

/**
 * A Bescheid year as the split needs it: one filing, an exact gross wage, the Bescheid's taxable income and tax.
 * Two single returns have two tariffs at once and give no split.
 */
function taxRateYearOf(g: GatheredYear, entry: YearHistoryEntry): TaxRateYear | null {
  const assessment = g.filings.length === 1 ? g.filings[0]!.facts.assessment : null
  const gross = entry.netto.beide.brutto
  if (assessment === null || gross.tier !== 'bescheid') return null
  const { zuVersteuerndesEinkommen: taxableIncome, festgesetzteSteuer: tax } = assessment
  if (taxableIncome === undefined || tax === undefined) return null
  return { year: g.year, filingType: g.input.filingType, income: gross.value, taxableIncome, tax }
}

function bescheidYears(years: readonly GatheredYear[], entries: readonly YearHistoryEntry[]): Map<number, TaxRateYear> {
  const byYear = new Map(entries.map((e) => [e.year, e]))
  const found = new Map<number, TaxRateYear>()
  for (const g of years) {
    const entry = byYear.get(g.year)
    const rateYear = entry === undefined ? null : taxRateYearOf(g, entry)
    if (rateYear !== null) found.set(g.year, rateYear)
  }
  return found
}

/** Why the tax rate moved, for every Bescheid year (ADR-0120): the year before is the calendar year before. */
export function taxRateTrends(years: readonly GatheredYear[], entries: readonly YearHistoryEntry[]): TaxRateTrend[] {
  const rateYears = bescheidYears(years, entries)
  return [...rateYears.values()].sort((a, b) => a.year - b.year).map((current) => ({ year: current.year, split: taxRateSplit(rateYears.get(current.year - 1) ?? null, current) }))
}

/** Gross and net in the prices of the newest year with a final index; null without a table or a final year. */
export function realFigures(entries: readonly YearHistoryEntry[], cpi: ConsumerPriceIndex | null): RealFigures | null {
  const referenceYear = cpi === null ? null : realReferenceYear(cpi)
  if (cpi === null || referenceYear === null) return null
  return {
    source: cpi.source,
    dataYear: cpi.dataYear,
    referenceYear,
    years: entries.map((e) => ({
      year: e.year,
      brutto: realValue(e.netto.beide.brutto, e.year, cpi),
      netto: realValue(e.netto.beide.netto, e.year, cpi),
      nettoA: realValue(e.netto.A.netto, e.year, cpi),
      nettoB: e.netto.B === null ? null : realValue(e.netto.B.netto, e.year, cpi),
    })),
  }
}

/** The cold progression between two Bescheid years in a row; none without the table. */
export function coldProgressionTrends(years: readonly GatheredYear[], entries: readonly YearHistoryEntry[], cpi: ConsumerPriceIndex | null): ColdProgressionTrend[] {
  if (cpi === null) return []
  const rateYears = bescheidYears(years, entries)
  return [...rateYears.values()]
    .sort((a, b) => a.year - b.year)
    .flatMap((current) => {
      const previous = rateYears.get(current.year - 1)
      if (previous === undefined) return []
      return [{ year: current.year, result: coldProgression({ previous: { year: previous.year, taxableIncome: previous.taxableIncome, filingType: previous.filingType }, current: { year: current.year, filingType: current.filingType }, cpi }) }]
    })
}
