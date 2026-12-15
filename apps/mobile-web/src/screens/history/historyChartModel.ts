import { sumEuroAmounts } from '@steuereule/core'
import type { NetFiguresDto, WorkExpenseFiguresDto, YearHistoryEntryDto } from '@steuereule/api-client'
import { bounds, exactValue, isHouseholdOnly, percent, signedEuro, thousands, type HistoryMetric, type HistoryPerson } from './historyFormat'
import { formatNumberIn, GERMAN } from '../../i18n/localeFormat'

/** One coloured part of a stacked bar. */
export type SegmentKind = 'netto' | 'steuern' | 'sozialversicherung' | 'fahrtweg' | 'homeoffice' | 'arbeitsmittel' | 'sonstiges' | 'summeLautBescheid'

export type GapReason = 'offen' | 'nichtAblesbar' | 'ohneBescheid' | 'nichtGemessen'

export type ChartColumn =
  /** `offen`: too few facts; `nichtAblesbar`: the Bescheid (an Eckjahr) does not say; `ohneBescheid`: an analysis of Bescheid years only (ADR-0126); `nichtGemessen`: no active time for the year. */
  | { readonly year: number; readonly kind: 'gap'; readonly reason: GapReason }
  | {
      readonly year: number
      readonly kind: 'stack'
      /** Tier `schaetzung`: dashed outline. */
      readonly estimated: boolean
      readonly segments: readonly { readonly kind: SegmentKind; readonly value: number }[]
      readonly label: string
      /** The Arbeitnehmer-Pauschbetrag line of the year (Werbungskosten). */
      readonly line: number | null
    }
  /** Tier `schaetzung` of the refund: a hatched band, labelled as a range. */
  | { readonly year: number; readonly kind: 'range'; readonly from: number; readonly to: number; readonly label: string }
  | {
      readonly year: number
      readonly kind: 'refund'
      readonly value: number
      /** What was declared in the app: the mark at the bar; the area between it and the bar is the cut. */
      readonly declared: number | null
      readonly label: string
      readonly cutLabel: string | null
    }
  | {
      readonly year: number
      readonly kind: 'quote'
      readonly from: number
      readonly to: number
      readonly marginal: number | null
      readonly label: string
    }

export interface ChartModel {
  readonly metric: HistoryMetric
  readonly min: number
  readonly max: number
  readonly ticks: readonly number[]
  readonly unit: 'euro' | 'percent'
  readonly columns: readonly ChartColumn[]
  /** Years whose Veranlagungsart differs from the year before (marked as a dashed line). */
  readonly filingTypeChanges: readonly { readonly year: number; readonly filingType: 'einzel' | 'zusammen' }[]
  /** A thin line over the bars, one point per column (null: none), e.g. the nominal net over the real one (ADR-0126 §3). */
  readonly overlay?: readonly (number | null)[]
  /** Years whose value lies beyond the axis: drawn to its edge with a break, the amount stays on the label. */
  readonly clipped?: readonly number[]
}

/** The person the metric is shown for: Erstattung and Steuerquote are always the household. */
export function effectivePerson(metric: HistoryMetric, person: HistoryPerson): HistoryPerson {
  return isHouseholdOnly(metric) ? 'beide' : person
}

export function netFor(entry: YearHistoryEntryDto, person: HistoryPerson): NetFiguresDto | null {
  if (person === 'beide') return entry.netto.beide
  if (person === 'A') return entry.netto.A
  return entry.netto.B
}

export function workFor(entry: YearHistoryEntryDto, person: HistoryPerson): WorkExpenseFiguresDto | null {
  if (person === 'beide') return entry.werbungskosten.beide
  if (person === 'A') return entry.werbungskosten.A
  return entry.werbungskosten.B
}

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000]

/** Round axis ticks from `lo` to `hi` (both included), at most about five lines. */
export function niceTicks(lo: number, hi: number): number[] {
  const span = Math.max(hi - lo, 1)
  const step = STEPS.find((s) => span / s <= 4.6) ?? span / 4
  const start = Math.floor(lo / step) * step
  const end = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let v = start; v <= end + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)
  return ticks
}

function netColumn(entry: YearHistoryEntryDto, person: HistoryPerson, language: string): ChartColumn {
  const net = netFor(entry, person)
  const brutto = exactValue(net?.brutto)
  const netto = exactValue(net?.netto)
  if (net === null || brutto === null || netto === null) {
    return { year: entry.year, kind: 'gap', reason: entry.eckjahr ? 'nichtAblesbar' : 'offen' }
  }
  const taxes = sumEuroAmounts(exactValue(net.lohnsteuer) ?? 0, exactValue(net.solidaritaetszuschlag) ?? 0, exactValue(net.kirchensteuer) ?? 0)
  const social = exactValue(net.sozialversicherung) ?? 0
  const quote = exactValue(net.nettoQuote)
  return {
    year: entry.year,
    kind: 'stack',
    estimated: false,
    segments: [
      { kind: 'netto', value: netto },
      { kind: 'steuern', value: taxes },
      { kind: 'sozialversicherung', value: social },
    ],
    label: quote === null ? thousands(netto, language) : percent(quote, language),
    line: null,
  }
}

function workColumn(entry: YearHistoryEntryDto, person: HistoryPerson, language: string): ChartColumn {
  const work = workFor(entry, person)
  const total = bounds(work?.total)
  if (work === null || total === null) return { year: entry.year, kind: 'gap', reason: 'offen' }
  const estimated = work.total.tier === 'schaetzung'
  const segments: { kind: SegmentKind; value: number }[] = work.parts
    ? [
        { kind: 'fahrtweg', value: work.parts.fahrtweg },
        { kind: 'homeoffice', value: work.parts.homeoffice },
        { kind: 'arbeitsmittel', value: work.parts.arbeitsmittel },
        { kind: 'sonstiges', value: work.parts.sonstiges },
      ]
    : [{ kind: 'summeLautBescheid', value: total.to }]
  // The assessment may give a total without a full breakdown of the original claims.
  const sum = sumEuroAmounts(...segments.map(segment => segment.value))
  if (work.total.tier === 'bescheid' && sum > total.to) {
    segments.splice(0, segments.length, { kind: 'summeLautBescheid', value: total.to })
  }
  if (work.total.tier === 'bescheid' && sum < total.to) {
    segments.push({ kind: 'summeLautBescheid', value: total.to - sum })
  }
  return { year: entry.year, kind: 'stack', estimated, segments, label: thousands(work.total.tier === 'bescheid' ? total.to : sum, language), line: work.pauschbetrag }
}

function refundColumn(entry: YearHistoryEntryDto, language: string): ChartColumn {
  const amount = entry.erstattung.amount
  const value = exactValue(amount)
  if (value !== null) {
    const declared = entry.erstattung.declared
    const difference = entry.erstattung.difference
    return {
      year: entry.year,
      kind: 'refund',
      value,
      declared,
      label: signedEuro(value, language),
      cutLabel: difference !== null && difference !== 0 ? signedEuro(difference, language) : null,
    }
  }
  const range = bounds(amount)
  if (range !== null) return { year: entry.year, kind: 'range', from: range.from, to: range.to, label: rangeLabel(range.from, range.to, language) }
  return { year: entry.year, kind: 'gap', reason: 'offen' }
}

/** A span in thousands. Two back payments share one minus sign (`−45,5–45,7k`), as the Verlauf's list writes them. */
export function rangeLabel(from: number, to: number, language: string = GERMAN): string {
  if (thousands(from, language) === thousands(to, language)) {
    const exact = (n: number) => formatNumberIn(language, n, { maximumFractionDigits: 2 }).replace('-', '−')
    return exact(from) === exact(to) ? exact(from) : `${exact(from)}–${exact(to)}`
  }
  if (from < 0 && to < 0) {
    const [near, far] = [Math.abs(from), Math.abs(to)].sort((a, b) => a - b)
    return `−${thousands(near!, language).replace(/k$/, '')}–${thousands(far!, language)}`
  }
  return `${thousands(from, language)}–${thousands(to, language)}`
}

function quoteColumn(entry: YearHistoryEntryDto, language: string): ChartColumn {
  const effective = bounds(entry.steuerquote.effective)
  if (effective === null) return { year: entry.year, kind: 'gap', reason: entry.eckjahr ? 'nichtAblesbar' : 'offen' }
  const marginal = exactValue(entry.steuerquote.marginal) ?? bounds(entry.steuerquote.marginal)?.to ?? null
  const label = effective.from === effective.to ? percent(effective.from, language) : `${formatNumberIn(language, effective.from, { maximumFractionDigits: 1 })}–${percent(effective.to, language)}`
  return { year: entry.year, kind: 'quote', from: effective.from, to: effective.to, marginal, label }
}

function columnFor(entry: YearHistoryEntryDto, metric: HistoryMetric, person: HistoryPerson, language: string): ChartColumn {
  switch (metric) {
    case 'netto':
      return netColumn(entry, person, language)
    case 'werbungskosten':
      return workColumn(entry, person, language)
    case 'erstattung':
      return refundColumn(entry, language)
    case 'steuerquote':
      return quoteColumn(entry, language)
  }
}

/** The values a column spans, for the axis. */
function extentOf(column: ChartColumn): number[] {
  switch (column.kind) {
    case 'gap':
      return []
    case 'stack':
      return [0, sumEuroAmounts(...column.segments.map(segment => segment.value)), ...(column.line === null ? [] : [column.line])]
    case 'range':
      return [0, column.from, column.to]
    case 'refund':
      return [0, column.value, ...(column.declared === null ? [] : [column.declared])]
    case 'quote':
      return [0, column.to, ...(column.marginal === null ? [] : [column.marginal])]
  }
}

/** A year is an outlier when it reaches this many times further from zero than the next largest year. */
const OUTLIER_FACTOR = 4
/** How far past the ordinary years the axis reaches on an outlier's side. */
const OUTLIER_ROOM = 1.6

/**
 * One year far from all others (a back payment of 45.000 € beside refunds of a few hundred) would flatten every
 * other bar to a line. Such years are left out of the axis; null when no year stands out or too few would remain.
 */
function withoutOutliers(columns: readonly ChartColumn[]): { readonly values: number[]; readonly years: number[]; readonly below: boolean; readonly above: boolean } | null {
  const reach = (c: ChartColumn) => Math.max(0, ...extentOf(c).map(Math.abs))
  const ranked = columns.filter((c) => reach(c) > 0).sort((a, b) => reach(b) - reach(a))
  const out: ChartColumn[] = []
  while (ranked.length - out.length >= 3 && reach(ranked[out.length]!) > OUTLIER_FACTOR * reach(ranked[out.length + 1]!)) out.push(ranked[out.length]!)
  if (out.length === 0) return null
  const outValues = out.flatMap(extentOf)
  return {
    values: columns.filter((c) => !out.includes(c)).flatMap(extentOf),
    years: out.map((c) => c.year).sort((a, b) => a - b),
    below: outValues.some((v) => v < 0),
    above: outValues.some((v) => v > 0),
  }
}

/** The chart of one key figure over the years (mock `chart()`): one column per year, oldest first. */
export function buildChart(entries: readonly YearHistoryEntryDto[], metric: HistoryMetric, person: HistoryPerson, language: string = GERMAN): ChartModel {
  const who = effectivePerson(metric, person)
  const columns = entries.map((e) => columnFor(e, metric, who, language))
  const values = columns.flatMap(extentOf)
  const unit = metric === 'steuerquote' ? 'percent' : 'euro'
  let ticks: number[]
  let clipped: readonly number[] = []
  if (metric === 'steuerquote') {
    const top = Math.max(40, ...values)
    ticks = niceTicks(0, top)
  } else {
    const kept = metric === 'erstattung' ? withoutOutliers(columns) : null
    if (kept === null) {
      ticks = niceTicks(Math.min(0, ...values), Math.max(1, ...values) * 1.12)
    } else {
      // The axis follows the ordinary years; towards the outlier it reaches a little further, so its bar stays the longest.
      const reach = Math.max(1, ...kept.values.map(Math.abs)) * OUTLIER_ROOM
      const lo = Math.min(0, ...kept.values, ...(kept.below ? [-reach] : []))
      const hi = Math.max(1, ...kept.values, ...(kept.above ? [reach] : []))
      ticks = niceTicks(lo, hi * 1.12)
      clipped = kept.years
    }
  }
  return {
    ...(clipped.length > 0 ? { clipped } : {}),
    metric,
    unit,
    min: ticks[0] ?? 0,
    max: ticks[ticks.length - 1] ?? 1,
    ticks,
    columns,
    filingTypeChanges: who === 'beide' ? entries.filter((e, index) => e.filingTypeChanged && !e.missing.includes('veranlagungsart') && !entries[index - 1]?.missing.includes('veranlagungsart')).map((e) => ({ year: e.year, filingType: e.filingType })) : [],
  }
}

/** The points of a mini trend (KPI tile): exact values, ranges by their bounds' middle only for the line's shape; open years skipped. */
export function sparkPoints(values: readonly ({ readonly from: number; readonly to: number } | null)[]): string {
  const pts = values.map((v, i) => (v === null ? null : ([i, (v.from + v.to) / 2] as const))).filter((p): p is readonly [number, number] => p !== null)
  if (pts.length < 2) return ''
  const lo = Math.min(...pts.map((p) => p[1]))
  const hi = Math.max(...pts.map((p) => p[1]))
  const n = Math.max(values.length - 1, 1)
  return pts.map(([i, v]) => `${(4 + (i / n) * 92).toFixed(1)},${(19 - (hi === lo ? 0.5 : (v - lo) / (hi - lo)) * 16).toFixed(1)}`).join(' ')
}

/**
 * One series of amounts per year for the group tabs of „Entwicklung“ (ADR-0099 §3, §7): signed amounts as
 * refund bars (green above the line, red below), positive ones as a single bar; a year without a value is a gap.
 */
export function buildAmountChart(points: readonly { readonly year: number; readonly value: number | null }[], style: 'signed' | 'bar' = 'signed'): ChartModel {
  const columns: ChartColumn[] = points.map(({ year, value }) => {
    if (value === null) return { year, kind: 'gap', reason: 'offen' }
    if (style === 'bar') return { year, kind: 'stack', estimated: false, segments: [{ kind: 'steuern', value }], label: thousands(value), line: null }
    return { year, kind: 'refund', value, declared: null, label: signedEuro(value), cutLabel: null }
  })
  return chartOfColumns(columns)
}

/** A chart of amounts per year from its finished columns (refund bars, ranges, gaps), on the axis that holds them all. */
export function chartOfColumns(columns: readonly ChartColumn[], overlay?: readonly (number | null)[]): ChartModel {
  const values = [...columns.flatMap(extentOf), ...(overlay ?? []).filter((v): v is number => v !== null)]
  const ticks = niceTicks(Math.min(0, ...values) * 1.12, Math.max(1, ...values) * 1.12)
  return { metric: 'erstattung', unit: 'euro', min: ticks[0] ?? 0, max: ticks[ticks.length - 1] ?? 1, ticks, columns, filingTypeChanges: [], ...(overlay ? { overlay } : {}) }
}
