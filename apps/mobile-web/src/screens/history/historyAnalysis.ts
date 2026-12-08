import type { TFunction } from 'i18next'
import type { CoupleAdvantagePointDto, RealValueDto, ReductionStepDto, YearAnalysisDto, YearHistoryEntryDto, YearHistoryResponseDto } from '@steuereule/api-client'
import { formatEuro } from '@steuereule/core'
import { formatNumberIn, GERMAN } from '../../i18n/localeFormat'
import { chartOfColumns, netFor, type ChartColumn, type ChartModel } from './historyChartModel'
import { exactValue, percent, signedEuro, signedRangeText, thousands, type HistoryMetric, type HistoryPerson } from './historyFormat'

/** The six analyses of a Bescheid year (ADR-0126), chips beside the four key figures. */
export type AnalysisMetric = 'nettoReal' | 'tausend' | 'gesenkt' | 'splitting' | 'wechselkurs' | 'proStunde'

/** What a chip picks: one of the four key figures or one of the analyses. */
export type HistoryView = { readonly kind: 'metric'; readonly metric: HistoryMetric } | { readonly kind: 'analysis'; readonly analysis: AnalysisMetric }

/** The two chip groups (ADR-0126 §7): what it came to, and why. */
export const CHIP_GROUPS: ReadonlyArray<{ readonly id: 'geld' | 'warum'; readonly views: readonly HistoryView[] }> = [
  {
    id: 'geld',
    views: [
      { kind: 'metric', metric: 'erstattung' },
      { kind: 'metric', metric: 'netto' },
      { kind: 'analysis', analysis: 'nettoReal' },
      { kind: 'metric', metric: 'steuerquote' },
      { kind: 'analysis', analysis: 'tausend' },
    ],
  },
  {
    id: 'warum',
    views: [
      { kind: 'metric', metric: 'werbungskosten' },
      { kind: 'analysis', analysis: 'gesenkt' },
      { kind: 'analysis', analysis: 'splitting' },
      { kind: 'analysis', analysis: 'wechselkurs' },
      { kind: 'analysis', analysis: 'proStunde' },
    ],
  },
]

export const viewKey = (view: HistoryView): string => (view.kind === 'metric' ? view.metric : view.analysis)

/** Netto real, 1.000 € and Wechselkurs are per person; the others are the household's (ADR-0126 §7). */
export function isPerPerson(analysis: AnalysisMetric): boolean {
  return analysis === 'nettoReal' || analysis === 'tausend' || analysis === 'wechselkurs'
}

/**
 * The person an analysis is shown for. Netto real has a household figure; 1.000 € and Wechselkurs exist only per
 * person, so „Wir beide“ shows Person A and says so.
 */
export function analysisPerson(analysis: AnalysisMetric, person: HistoryPerson): HistoryPerson {
  if (!isPerPerson(analysis)) return 'beide'
  if (analysis === 'nettoReal') return person
  return person === 'beide' ? 'A' : person
}

export const analysisOf = (data: YearHistoryResponseDto, year: number): YearAnalysisDto | null => data.trends.analysis.find((a) => a.year === year) ?? null

const realValue = (value: RealValueDto | null | undefined): number | null => (value?.tier === 'bescheid' && typeof value.value === 'number' ? value.value : null)

/** The net in the prices of the reference year, and the nominal net beside it; null without both (§ 3). */
export function realNetOf(data: YearHistoryResponseDto, entry: YearHistoryEntryDto, person: HistoryPerson): { readonly real: number; readonly nominal: number; readonly referenceYear: number } | null {
  const row = data.trends.real?.years.find((r) => r.year === entry.year)
  const value = person === 'beide' ? row?.netto : person === 'A' ? row?.nettoA : row?.nettoB
  const real = realValue(value)
  const nominal = exactValue(netFor(entry, person)?.netto)
  if (real === null || nominal === null || value === null || value === undefined) return null
  return { real, nominal, referenceYear: value.referenceYear }
}

export const extraOf = (a: YearAnalysisDto | null, person: HistoryPerson) => a?.extraThousand.find((e) => e.person === person)?.result ?? null
export const exchangeOf = (a: YearAnalysisDto | null, person: HistoryPerson) => a?.exchangeRate.find((e) => e.person === person) ?? null
export const coupleOf = (data: YearHistoryResponseDto, year: number): CoupleAdvantagePointDto | null => data.trends.couples.points.find((p) => p.year === year) ?? null

/** What the steps of a waterfall took off together. */
export const reductionTotal = (steps: readonly ReductionStepDto[]): number => steps.reduce((sum, s) => sum + s.amountEur, 0)

/** One column per year of the Verlauf: a value for a Bescheid year, a gap that says why for the others. */
function columnOf(data: YearHistoryResponseDto, entry: YearHistoryEntryDto, analysis: AnalysisMetric, person: HistoryPerson): ChartColumn {
  const year = entry.year
  const a = analysisOf(data, year)
  if (a === null) return { year, kind: 'gap', reason: 'ohneBescheid' }
  const bar = (value: number, label: string): ChartColumn => ({ year, kind: 'stack', estimated: false, segments: [{ kind: 'netto', value }], label, line: null })
  const signed = (value: number): ChartColumn => ({ year, kind: 'refund', value, declared: null, label: signedEuro(value), cutLabel: null })
  const open: ChartColumn = { year, kind: 'gap', reason: 'offen' }
  switch (analysis) {
    case 'nettoReal': {
      const real = realNetOf(data, entry, person)
      return real === null ? open : bar(real.real, thousands(real.real))
    }
    case 'tausend': {
      const extra = extraOf(a, person)
      if (extra === null) return open
      return {
        year,
        kind: 'stack',
        estimated: false,
        segments: [
          { kind: 'netto', value: extra.netEur },
          { kind: 'steuern', value: extra.incomeTaxEur + extra.soliEur + extra.churchTaxEur },
          { kind: 'sozialversicherung', value: extra.socialEur },
        ],
        label: formatEuro(extra.netEur),
        line: null,
      }
    }
    case 'gesenkt':
      return a.waterfall === null ? open : bar(reductionTotal(a.waterfall.steps), thousands(reductionTotal(a.waterfall.steps)))
    case 'splitting': {
      const point = coupleOf(data, year)
      if (point === null) return open
      if (point.advantage.kind === 'exact' && typeof point.advantage.value === 'number') return signed(point.advantage.value)
      const range = point.advantage.range
      return range ? { year, kind: 'range', from: range.from, to: range.to, label: signedRangeText(range.from, range.to) } : open
    }
    case 'wechselkurs': {
      const effect = exchangeOf(a, person)
      return effect === null ? open : signed(effect.result.netEur)
    }
    case 'proStunde': {
      const perHour = a.perHour?.perHourEur ?? null
      return perHour === null ? { year, kind: 'gap', reason: a.perHour === null ? 'offen' : 'nichtGemessen' } : bar(perHour, formatEuro(perHour))
    }
  }
}

/** The chart of one analysis over the years; Netto real carries the nominal net as a line over its bars. */
export function buildAnalysisChart(data: YearHistoryResponseDto, analysis: AnalysisMetric, person: HistoryPerson): ChartModel {
  const who = analysisPerson(analysis, person)
  const columns = data.years.map((entry) => columnOf(data, entry, analysis, who))
  if (analysis !== 'nettoReal') return chartOfColumns(columns)
  const overlay = data.years.map((entry) => (analysisOf(data, entry.year) === null ? null : (realNetOf(data, entry, who)?.nominal ?? null)))
  return chartOfColumns(columns, overlay)
}

/** `0,9365` for an exchange rate. */
export const rateText = (rate: number): string => formatNumberIn(GERMAN, rate, { maximumFractionDigits: 4 })

/** Why a Bescheid year has no waterfall, and with it no saving per hour (ADR-0126 §4). */
export function waterfallMissingText(a: YearAnalysisDto, tr: TFunction): string {
  switch (a.waterfallMissing) {
    case 'tarifWeichtAb':
      return tr('verlauf.auswertung.gesenkt.tarifWeichtAb')
    case 'ohneWerte':
      return tr('verlauf.auswertung.gesenkt.ohneWerte')
    default:
      return tr('verlauf.auswertung.gesenkt.zweiErklaerungen')
  }
}

/** The step's name in the waterfall. */
export function stepLabel(step: ReductionStepDto, tr: TFunction): string {
  switch (step.key) {
    case 'pauschbetrag':
      return tr('verlauf.auswertung.schritt.pauschbetrag')
    case 'werbungskosten':
      return tr('verlauf.auswertung.schritt.werbungskosten')
    case 'vorsorge':
      return tr('verlauf.auswertung.schritt.vorsorge')
    case 'sonderausgaben':
      return tr('verlauf.auswertung.schritt.sonderausgaben')
    case 'aussergewoehnlich':
      return tr('verlauf.auswertung.schritt.aussergewoehnlich')
    case 'kinderfreibetrag':
      return tr('verlauf.auswertung.schritt.kinderfreibetrag')
    case 'splitting':
      return tr('verlauf.auswertung.schritt.splitting')
    case 'steuerermaessigung':
      return tr('verlauf.auswertung.schritt.steuerermaessigung')
  }
}

/** The newest Bescheid year that has a value for the analysis, for the owl's sentence. */
function newestWithValue(data: YearHistoryResponseDto, analysis: AnalysisMetric, person: HistoryPerson): YearHistoryEntryDto | null {
  for (let i = data.years.length - 1; i >= 0; i--) {
    const entry = data.years[i]!
    if (columnOf(data, entry, analysis, person).kind !== 'gap') return entry
  }
  return null
}

/** The owl's one sentence on an analysis (ADR-0126 §8), on its newest year with a value. */
export function analysisSentence(data: YearHistoryResponseDto, analysis: AnalysisMetric, person: HistoryPerson, tr: TFunction): string {
  const who = analysisPerson(analysis, person)
  const entry = newestWithValue(data, analysis, who)
  if (data.trends.analysis.length === 0) return tr('verlauf.auswertung.eule.keinBescheid')
  if (entry === null) return analysis === 'proStunde' ? tr('verlauf.auswertung.eule.proStundeNoch') : tr('verlauf.auswertung.eule.keinWert')
  const jahr = entry.year
  const a = analysisOf(data, jahr)
  switch (analysis) {
    case 'nettoReal': {
      const real = realNetOf(data, entry, who)!
      return tr('verlauf.auswertung.eule.nettoReal', { jahr, netto: formatEuro(real.nominal), real: formatEuro(real.real), bezug: real.referenceYear })
    }
    case 'tausend': {
      const extra = extraOf(a, who)!
      return tr('verlauf.auswertung.eule.tausend', { jahr, netto: formatEuro(extra.netEur), brutto: formatEuro(extra.extraEur) })
    }
    case 'gesenkt': {
      const w = a!.waterfall!
      const biggest = [...w.steps].sort((x, y) => y.amountEur - x.amountEur)[0]
      return tr('verlauf.auswertung.eule.gesenkt', { jahr, ohne: formatEuro(w.withoutReductionsEur), fest: formatEuro(w.assessedTaxEur), schritt: biggest ? stepLabel(biggest, tr) : '' })
    }
    case 'splitting': {
      const point = coupleOf(data, jahr)!
      const value = point.advantage.kind === 'exact' && typeof point.advantage.value === 'number' ? formatEuro(Math.abs(point.advantage.value)) : point.advantage.range ? signedRangeText(point.advantage.range.from, point.advantage.range.to) : ''
      if (point.better === 'zusammen') return tr('verlauf.auswertung.eule.splittingZusammen', { jahr, betrag: value })
      if (point.better === 'einzel') return tr('verlauf.auswertung.eule.splittingEinzel', { jahr, betrag: value })
      return tr('verlauf.auswertung.eule.splittingGleich', { jahr })
    }
    case 'wechselkurs': {
      const effect = exchangeOf(a, who)!
      return tr('verlauf.auswertung.eule.wechselkurs', { jahr, kurs: rateText(effect.rate), vorjahr: rateText(effect.previousRate), effekt: signedEuro(effect.result.netEur) })
    }
    case 'proStunde': {
      const perHour = a!.perHour!
      return tr('verlauf.auswertung.eule.proStunde', { jahr, ersparnis: formatEuro(perHour.savingEur), proStunde: formatEuro(perHour.perHourEur ?? 0) })
    }
  }
}

/** The share of 1.000 € more gross that goes to tax and contributions, in %. */
export const marginalBurden = (extra: { readonly netEur: number; readonly extraEur: number }): string => percent(extra.extraEur > 0 ? ((extra.extraEur - extra.netEur) / extra.extraEur) * 100 : 0)
