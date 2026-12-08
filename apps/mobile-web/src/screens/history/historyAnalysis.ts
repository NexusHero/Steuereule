import type { TFunction } from 'i18next'
import type {
  CoupleAdvantagePointDto,
  ExtraThousandDto,
  PersonExchangeRateEffectDto,
  PersonRealNetDto,
  ReductionStepDto,
  ReductionWaterfallDto,
  SavingPerHourDto,
  YearAnalysisDto,
  YearHistoryEntryDto,
  YearHistoryResponseDto,
} from '@steuereule/api-client'
import { formatEuro } from '@steuereule/core'
import { formatNumberIn, GERMAN } from '../../i18n/localeFormat'
import { durationText } from '../../lib/activeTime/duration'
import { chartOfColumns, type ChartColumn, type ChartModel } from './historyChartModel'
import { percent, signedEuro, signedRangeText, thousands, type HistoryMetric, type HistoryPerson } from './historyFormat'
import type { LabelValueRow } from './LabelValueRows'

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

/** A part of the picked year's detail, in order: a figure, a note, or one of the two built views. */
export type DetailPart =
  | { readonly kind: 'row'; readonly row: LabelValueRow }
  | { readonly kind: 'note'; readonly key: string; readonly text: string }
  | { readonly kind: 'waterfall'; readonly waterfall: ReductionWaterfallDto }
  /** The cold progression of the year, in its own line (ADR-0120). */
  | { readonly kind: 'coldProgression'; readonly year: number }

/** Which chart legend an analysis shows. */
export type AnalysisLegend = 'keine' | 'segmente' | 'realNominal'

/** A Bescheid year as an analysis reads it. */
interface YearContext {
  readonly data: YearHistoryResponseDto
  readonly year: number
  readonly analysis: YearAnalysisDto
  readonly person: HistoryPerson
}

/**
 * One analysis, whole: where its value of a year comes from and how that value is shown in the chart, the data
 * table, the year's detail and the owl's sentence. A new analysis is one more of these, nothing else.
 */
interface AnalysisDefinition<V> {
  /** `haushalt`: one figure for the household. `person`: only per person. `beides`: the household and each person. */
  readonly scope: 'haushalt' | 'person' | 'beides'
  readonly legend: AnalysisLegend
  /** The year's value; null when the year has none. */
  read(ctx: YearContext): V | null
  /** Why the year has no value. */
  missing(ctx: YearContext, tr: TFunction): string
  column(value: V, year: number): ChartColumn
  /** A point of the thin line over the bars. */
  overlay?(value: V): number
  heads(tr: TFunction): string[]
  cells(value: V, dash: string): string[]
  detail(value: V, ctx: YearContext, tr: TFunction): DetailPart[]
  sentence(value: V, year: number, tr: TFunction): string
  /** The owl's sentence while no year has a value. */
  noValue(tr: TFunction): string
}

/** An analysis with its value type closed over: what the chart, the table, the detail and the owl ask of it. */
interface Analysis {
  readonly scope: 'haushalt' | 'person' | 'beides'
  readonly legend: AnalysisLegend
  heads(tr: TFunction): string[]
  noValue(tr: TFunction): string
  column(ctx: YearContext): ChartColumn
  overlay(ctx: YearContext): number | null
  cells(ctx: YearContext, dash: string): string[] | null
  detail(ctx: YearContext, tr: TFunction): DetailPart[]
  sentence(ctx: YearContext, tr: TFunction): string | null
}

const row = (label: string, value: string, sum = false): DetailPart => ({ kind: 'row', row: sum ? { label, value, sum: true, testID: 'verlauf-auswertung-summe' } : { label, value } })
const note = (key: string, text: string): DetailPart => ({ kind: 'note', key, text })
const bar = (year: number, value: number, label: string): ChartColumn => ({ year, kind: 'stack', estimated: false, segments: [{ kind: 'netto', value }], label, line: null })
const signedBar = (year: number, value: number): ChartColumn => ({ year, kind: 'refund', value, declared: null, label: signedEuro(value), cutLabel: null })
const gap = (year: number, reason: 'offen' | 'ohneBescheid' | 'nichtGemessen'): ChartColumn => ({ year, kind: 'gap', reason })
const minus = (n: number): string => `− ${formatEuro(n)}`

function define<V>(d: AnalysisDefinition<V>): Analysis {
  return {
    scope: d.scope,
    legend: d.legend,
    heads: d.heads,
    noValue: d.noValue,
    column: (ctx) => {
      const value = d.read(ctx)
      return value === null ? gap(ctx.year, 'offen') : d.column(value, ctx.year)
    },
    overlay: (ctx) => {
      const value = d.read(ctx)
      return value === null || d.overlay === undefined ? null : d.overlay(value)
    },
    cells: (ctx, dash) => {
      const value = d.read(ctx)
      return value === null ? null : d.cells(value, dash)
    },
    detail: (ctx, tr) => {
      const value = d.read(ctx)
      return value === null ? [note('ohne', d.missing(ctx, tr))] : d.detail(value, ctx, tr)
    },
    sentence: (ctx, tr) => {
      const value = d.read(ctx)
      return value === null ? null : d.sentence(value, ctx.year, tr)
    },
  }
}

/** What the steps of a waterfall took off together. */
export const reductionTotal = (steps: readonly ReductionStepDto[]): number => steps.reduce((sum, s) => sum + s.amountEur, 0)

/** `0,9365` for an exchange rate. */
const rateText = (rate: number): string => formatNumberIn(GERMAN, rate, { maximumFractionDigits: 4 })

/** The share of more gross that goes to tax and contributions, in %. */
const marginalBurden = (extra: ExtraThousandDto): string => percent(extra.extraEur > 0 ? ((extra.extraEur - extra.netEur) / extra.extraEur) * 100 : 0)

const taxOf = (extra: ExtraThousandDto): number => extra.incomeTaxEur + extra.soliEur + extra.churchTaxEur

/** The joint return's advantage as text: a figure, a range where the Bescheid can be split two ways, else `none`. */
function advantageText(point: CoupleAdvantagePointDto, none: string, format: (value: number) => string = signedEuro): string {
  if (point.advantage.kind === 'exact' && typeof point.advantage.value === 'number') return format(point.advantage.value)
  return point.advantage.range ? signedRangeText(point.advantage.range.from, point.advantage.range.to) : none
}

/** Why a Bescheid year has no waterfall (ADR-0126 §4). */
function waterfallMissingText(a: YearAnalysisDto, tr: TFunction): string {
  if (a.waterfallMissing === 'tarifWeichtAb') return tr('verlauf.auswertung.gesenkt.tarifWeichtAb')
  if (a.waterfallMissing === 'ohneWerte') return tr('verlauf.auswertung.gesenkt.ohneWerte')
  return tr('verlauf.auswertung.gesenkt.zweiErklaerungen')
}

/** Why a Bescheid year has no saving per hour: it is built on the waterfall's entered steps (ADR-0126 §6). */
function perHourMissingText(a: YearAnalysisDto, tr: TFunction): string {
  if (a.waterfallMissing === 'tarifWeichtAb') return tr('verlauf.auswertung.proStunde.ohne.tarifWeichtAb')
  if (a.waterfallMissing === 'ohneWerte') return tr('verlauf.auswertung.proStunde.ohne.ohneWerte')
  return tr('verlauf.auswertung.proStunde.ohne.zweiErklaerungen')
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

const noValue = (tr: TFunction): string => tr('verlauf.auswertung.eule.keinWert')

const ANALYSES: Readonly<Record<AnalysisMetric, Analysis>> = {
  nettoReal: define<PersonRealNetDto>({
    scope: 'beides',
    legend: 'realNominal',
    read: ({ analysis, person }) => analysis.realNet.find((r) => r.person === person) ?? null,
    missing: ({ year }, tr) => tr('verlauf.auswertung.nettoReal.ohneIndex', { jahr: year }),
    column: (real, year) => bar(year, real.realEur, thousands(real.realEur)),
    overlay: (real) => real.nominalEur,
    heads: (tr) => [tr('verlauf.auswertung.nettoReal.nominal'), tr('verlauf.auswertung.legende.real')],
    cells: (real) => [formatEuro(real.nominalEur), formatEuro(real.realEur)],
    detail: (real, { year, person }, tr) => [
      row(tr('verlauf.auswertung.nettoReal.nominal'), formatEuro(real.nominalEur)),
      row(tr('verlauf.auswertung.nettoReal.real', { bezug: real.referenceYear }), formatEuro(real.realEur), true),
      // The cold progression is the household's; one person's line would compare a different sum.
      ...(person === 'beide' ? [{ kind: 'coldProgression', year } as const] : []),
    ],
    sentence: (real, jahr, tr) => tr('verlauf.auswertung.eule.nettoReal', { jahr, netto: formatEuro(real.nominalEur), real: formatEuro(real.realEur), bezug: real.referenceYear }),
    noValue,
  }),

  tausend: define<ExtraThousandDto>({
    scope: 'person',
    legend: 'segmente',
    read: ({ analysis, person }) => analysis.extraThousand.find((e) => e.person === person)?.result ?? null,
    missing: (_ctx, tr) => tr('verlauf.auswertung.tausend.ohneLohn'),
    column: (extra, year) => ({
      year,
      kind: 'stack',
      estimated: false,
      segments: [
        { kind: 'netto', value: extra.netEur },
        { kind: 'steuern', value: taxOf(extra) },
        { kind: 'sozialversicherung', value: extra.socialEur },
      ],
      label: formatEuro(extra.netEur),
      line: null,
    }),
    heads: (tr) => [tr('verlauf.detail.lohnsteuer'), tr('verlauf.detail.sozialversicherung'), tr('verlauf.auswertung.tausend.netto')],
    cells: (extra) => [formatEuro(taxOf(extra)), formatEuro(extra.socialEur), formatEuro(extra.netEur)],
    detail: (extra, _ctx, tr) => [
      row(tr('verlauf.auswertung.tausend.mehrBrutto'), formatEuro(extra.extraEur)),
      row(tr('verlauf.detail.lohnsteuer'), minus(extra.incomeTaxEur)),
      ...(extra.soliEur > 0 ? [row(tr('verlauf.detail.soli'), minus(extra.soliEur))] : []),
      ...(extra.churchTaxEur > 0 ? [row(tr('verlauf.detail.kirchensteuer'), minus(extra.churchTaxEur))] : []),
      row(tr('verlauf.detail.sozialversicherung'), minus(extra.socialEur)),
      row(tr('verlauf.auswertung.tausend.netto'), formatEuro(extra.netEur), true),
      note('belastung', tr('verlauf.auswertung.tausend.belastung', { quote: marginalBurden(extra) })),
      // Higher contributions are deductible: the tax is on less than the extra gross, or the figure says it is not.
      note(
        'vorsorge',
        extra.provisionDeductionEur === null ? tr('verlauf.auswertung.tausend.vorsorgeOffen') : tr('verlauf.auswertung.tausend.vorsorge', { betrag: formatEuro(extra.provisionDeductionEur) }),
      ),
      // Without the year's ceilings the contributions are the average rate: the figure says so.
      ...(extra.socialBasis === 'durchschnitt' ? [note('durchschnitt', tr('verlauf.auswertung.tausend.durchschnitt'))] : []),
    ],
    sentence: (extra, jahr, tr) => tr('verlauf.auswertung.eule.tausend', { jahr, netto: formatEuro(extra.netEur), brutto: formatEuro(extra.extraEur) }),
    noValue,
  }),

  gesenkt: define<ReductionWaterfallDto>({
    scope: 'haushalt',
    legend: 'keine',
    read: ({ analysis }) => analysis.waterfall,
    missing: ({ analysis }, tr) => waterfallMissingText(analysis, tr),
    column: (waterfall, year) => bar(year, reductionTotal(waterfall.steps), thousands(reductionTotal(waterfall.steps))),
    heads: (tr) => [tr('verlauf.auswertung.gesenkt.ohne'), tr('verlauf.auswertung.gesenkt.festgesetzt'), tr('verlauf.auswertung.gesenkt.gespart')],
    cells: (waterfall) => [formatEuro(waterfall.withoutReductionsEur), formatEuro(waterfall.assessedTaxEur), formatEuro(reductionTotal(waterfall.steps))],
    detail: (waterfall) => [{ kind: 'waterfall', waterfall }],
    sentence: (waterfall, jahr, tr) => {
      const biggest = [...waterfall.steps].sort((x, y) => y.amountEur - x.amountEur)[0]
      return tr('verlauf.auswertung.eule.gesenkt', { jahr, ohne: formatEuro(waterfall.withoutReductionsEur), fest: formatEuro(waterfall.assessedTaxEur), schritt: biggest ? stepLabel(biggest, tr) : '' })
    },
    noValue,
  }),

  splitting: define<CoupleAdvantagePointDto>({
    scope: 'haushalt',
    legend: 'keine',
    read: ({ data, year }) => data.trends.couples.points.find((p) => p.year === year) ?? null,
    missing: (_ctx, tr) => tr('verlauf.auswertung.splitting.keinVergleich'),
    column: (point, year) => {
      if (point.advantage.kind === 'exact' && typeof point.advantage.value === 'number') return signedBar(year, point.advantage.value)
      const range = point.advantage.range
      return range ? { year, kind: 'range', from: range.from, to: range.to, label: signedRangeText(range.from, range.to) } : gap(year, 'offen')
    },
    heads: (tr) => [tr('verlauf.auswertung.splitting.vorteil')],
    cells: (point, dash) => [advantageText(point, dash)],
    detail: (point, _ctx, tr) => [
      row(tr('verlauf.auswertung.splitting.vorteil'), advantageText(point, '–'), true),
      row(tr('verlauf.auswertung.splitting.erklaert'), tr(point.filedAs === 'zusammen' ? 'verlauf.detail.zusammen' : 'verlauf.detail.einzeln')),
      ...(point.approximate ? [note('etwa', tr('verlauf.auswertung.splitting.etwa'))] : []),
    ],
    sentence: (point, jahr, tr) => {
      const betrag = advantageText(point, '', (value) => formatEuro(Math.abs(value)))
      if (point.better === 'zusammen') return tr('verlauf.auswertung.eule.splittingZusammen', { jahr, betrag })
      if (point.better === 'einzel') return tr('verlauf.auswertung.eule.splittingEinzel', { jahr, betrag })
      return tr('verlauf.auswertung.eule.splittingGleich', { jahr })
    },
    noValue,
  }),

  wechselkurs: define<PersonExchangeRateEffectDto>({
    scope: 'person',
    legend: 'keine',
    read: ({ analysis, person }) => analysis.exchangeRate.find((e) => e.person === person) ?? null,
    missing: (_ctx, tr) => tr('verlauf.auswertung.wechselkurs.ohneVorjahr'),
    column: (effect, year) => signedBar(year, effect.result.netEur),
    heads: (tr) => [tr('verlauf.auswertung.wechselkurs.kursKurz'), tr('verlauf.auswertung.wechselkurs.netto')],
    cells: (effect) => [`${rateText(effect.previousRate)} → ${rateText(effect.rate)}`, signedEuro(effect.result.netEur)],
    detail: (effect, { year }, tr) => [
      row(tr('verlauf.auswertung.wechselkurs.kurs', { jahr: year }), rateText(effect.rate)),
      row(tr('verlauf.auswertung.wechselkurs.kurs', { jahr: year - 1 }), rateText(effect.previousRate)),
      row(tr('verlauf.auswertung.wechselkurs.brutto'), signedEuro(effect.result.grossEur)),
      row(tr('verlauf.detail.sozialversicherung'), signedEuro(-effect.result.socialEur)),
      row(tr('verlauf.auswertung.wechselkurs.steuer'), signedEuro(-effect.result.taxEur)),
      row(tr('verlauf.auswertung.wechselkurs.netto'), signedEuro(effect.result.netEur), true),
    ],
    sentence: (effect, jahr, tr) => tr('verlauf.auswertung.eule.wechselkurs', { jahr, kurs: rateText(effect.rate), vorjahr: rateText(effect.previousRate), effekt: signedEuro(effect.result.netEur) }),
    noValue,
  }),

  proStunde: define<SavingPerHourDto>({
    scope: 'haushalt',
    legend: 'keine',
    read: ({ analysis }) => analysis.perHour,
    missing: ({ analysis }, tr) => perHourMissingText(analysis, tr),
    // A year with a saving but too little measured time has no bar; its detail still shows the saving.
    column: (perHour, year) => (perHour.perHourEur === null ? gap(year, 'nichtGemessen') : bar(year, perHour.perHourEur, formatEuro(perHour.perHourEur))),
    heads: (tr) => [tr('verlauf.auswertung.proStunde.ersparnis'), tr('verlauf.auswertung.proStunde.zeit'), tr('verlauf.auswertung.proStunde.proStunde')],
    cells: (perHour, dash) => [formatEuro(perHour.savingEur), String(perHour.activeMinutes), perHour.perHourEur === null ? dash : formatEuro(perHour.perHourEur)],
    detail: (perHour, { year }, tr) => [
      row(tr('verlauf.auswertung.proStunde.ersparnis'), formatEuro(perHour.savingEur)),
      row(tr('verlauf.auswertung.proStunde.zeit'), perHour.activeMinutes === 0 ? '–' : durationText(perHour.activeMinutes, tr)),
      perHour.perHourEur === null
        ? note('nicht', tr(perHour.activeMinutes === 0 ? 'verlauf.auswertung.proStunde.nichtGemessen' : 'verlauf.auswertung.proStunde.zuKurz', { jahr: year }))
        : row(tr('verlauf.auswertung.proStunde.proStunde'), formatEuro(perHour.perHourEur), true),
    ],
    sentence: (perHour, jahr, tr) =>
      perHour.perHourEur === null ? tr('verlauf.auswertung.eule.proStundeNoch') : tr('verlauf.auswertung.eule.proStunde', { jahr, ersparnis: formatEuro(perHour.savingEur), proStunde: formatEuro(perHour.perHourEur) }),
    noValue: (tr) => tr('verlauf.auswertung.eule.proStundeNoch'),
  }),
}

export const analysisLegend = (analysis: AnalysisMetric): AnalysisLegend => ANALYSES[analysis].legend

/**
 * The person an analysis is shown for. Netto real has a household figure; 1.000 € and Wechselkurs exist only per
 * person, so „Wir beide“ shows Person A and says so.
 */
export function analysisPerson(analysis: AnalysisMetric, person: HistoryPerson): HistoryPerson {
  const scope = ANALYSES[analysis].scope
  if (scope === 'haushalt') return 'beide'
  if (scope === 'beides') return person
  return person === 'beide' ? 'A' : person
}

/** The year as an analysis reads it; null for a year without a Bescheid: only Bescheid years have analyses (ADR-0126 §7). */
function contextOf(data: YearHistoryResponseDto, year: number, person: HistoryPerson): YearContext | null {
  const analysis = data.trends.analysis.find((a) => a.year === year)
  return analysis === undefined ? null : { data, year, analysis, person }
}

export const hasAnalysis = (data: YearHistoryResponseDto, year: number): boolean => data.trends.analysis.some((a) => a.year === year)

/** The chart of one analysis over the years: a value for a Bescheid year, a gap that says why for the others. */
export function buildAnalysisChart(data: YearHistoryResponseDto, analysis: AnalysisMetric, person: HistoryPerson): ChartModel {
  const definition = ANALYSES[analysis]
  const contexts = data.years.map((entry) => ({ year: entry.year, ctx: contextOf(data, entry.year, analysisPerson(analysis, person)) }))
  const columns = contexts.map(({ year, ctx }) => (ctx === null ? gap(year, 'ohneBescheid') : definition.column(ctx)))
  const overlay = contexts.map(({ ctx }) => (ctx === null ? null : definition.overlay(ctx)))
  return overlay.some((point) => point !== null) ? chartOfColumns(columns, overlay) : chartOfColumns(columns)
}

/** The numbers behind the chart: one row per year, a dash where the year has no value. `person` is the one the analysis is shown for. */
export function analysisTable(data: YearHistoryResponseDto, analysis: AnalysisMetric, person: HistoryPerson, tr: TFunction): { readonly heads: string[]; readonly rows: string[][] } {
  const definition = ANALYSES[analysis]
  const dash = '–'
  const heads = definition.heads(tr)
  const rows = data.years.map((entry) => {
    const ctx = contextOf(data, entry.year, person)
    return [String(entry.year), ...((ctx === null ? null : definition.cells(ctx, dash)) ?? heads.map(() => dash))]
  })
  return { heads: [tr('verlauf.tabelle.jahr'), ...heads], rows }
}

/** The picked year's detail; a note where the year has no value, and why. `person` is the one the analysis is shown for. */
export function analysisDetail(data: YearHistoryResponseDto, entry: YearHistoryEntryDto, analysis: AnalysisMetric, person: HistoryPerson, tr: TFunction): DetailPart[] {
  const ctx = contextOf(data, entry.year, person)
  return ctx === null ? [note('ohne', tr('verlauf.auswertung.ohneBescheid', { jahr: entry.year }))] : ANALYSES[analysis].detail(ctx, tr)
}

/** The owl's one sentence on an analysis (ADR-0126 §8), on its newest year with a value in the chart. */
export function analysisSentence(data: YearHistoryResponseDto, analysis: AnalysisMetric, person: HistoryPerson, tr: TFunction): string {
  if (data.trends.analysis.length === 0) return tr('verlauf.auswertung.eule.keinBescheid')
  const definition = ANALYSES[analysis]
  const who = analysisPerson(analysis, person)
  for (let i = data.years.length - 1; i >= 0; i--) {
    const ctx = contextOf(data, data.years[i]?.year ?? Number.NaN, who)
    if (ctx === null || definition.column(ctx).kind === 'gap') continue
    const sentence = definition.sentence(ctx, tr)
    if (sentence !== null) return sentence
  }
  return definition.noValue(tr)
}
