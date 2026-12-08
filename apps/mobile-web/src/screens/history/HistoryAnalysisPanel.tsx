import { isValidElement, useState, type ReactElement } from 'react'
import { Pressable, ScrollView, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useBreakpoint, useTheme, type UiTheme } from '@steuereule/ui'
import type { ReductionWaterfallDto, YearHistoryEntryDto, YearHistoryResponseDto } from '@steuereule/api-client'
import { formatEuro } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { HistoryChart, SegmentSwatch } from './HistoryChart'
import { LabelValueRows, type LabelValueRow } from './LabelValueRows'
import { RealFigureLine } from './HistoryTrendLines'
import {
  analysisOf,
  analysisPerson,
  analysisSentence,
  buildAnalysisChart,
  coupleOf,
  exchangeOf,
  extraOf,
  marginalBurden,
  rateText,
  realNetOf,
  reductionTotal,
  stepLabel,
  waterfallMissingText,
  type AnalysisMetric,
} from './historyAnalysis'
import { durationText } from '../../lib/activeTime/duration'
import { signedEuro, signedRangeText, type HistoryPerson } from './historyFormat'
import { historyStyles } from './historyStyles'

export interface HistoryAnalysisPanelProps {
  readonly data: YearHistoryResponseDto
  readonly analysis: AnalysisMetric
  readonly person: HistoryPerson
  readonly selectedYear: number
  readonly onSelectYear: (year: number) => void
}

/** One of the six analyses of the Bescheid years (ADR-0126): the chart over the years, the picked year, the owl's sentence. */
export function HistoryAnalysisPanel({ data, analysis, person, selectedYear, onSelectYear }: HistoryAnalysisPanelProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [tableOpen, setTableOpen] = useState(false)
  const who = analysisPerson(analysis, person)
  const twoPeople = data.years.some((y) => y.persons.includes('B'))
  const model = buildAnalysisChart(data, analysis, person)
  const years = data.years
  const entry = years.find((y) => y.year === selectedYear) ?? years[years.length - 1]!
  const range = `${years[0]!.year}–${years[years.length - 1]!.year}`
  const title = `${tr(`verlauf.auswertung.${analysis}.titel`)}${who === 'beide' || !twoPeople ? '' : ` · ${tr(`verlauf.person.${who}`)}`}`

  const chartCard = (
    <View style={s.card} testID="verlauf-auswertung-karte">
      <Text style={s.cardTitle} accessibilityRole="header" testID="verlauf-karte-titel">
        {title}
      </Text>
      <Text style={s.sub}>{tr(`verlauf.auswertung.${analysis}.sub`)}</Text>
      {person === 'beide' && who !== 'beide' && twoPeople ? (
        <Text style={s.hint} testID="verlauf-hinweis-person">
          {tr('verlauf.auswertung.hinweisPerson')}
        </Text>
      ) : null}
      {person !== 'beide' && who === 'beide' ? (
        <Text style={s.hint} testID="verlauf-hinweis-haushalt">
          {tr('verlauf.hinweisHaushalt')}
        </Text>
      ) : null}
      <HistoryChart
        model={model}
        selectedYear={entry.year}
        onSelectYear={onSelectYear}
        accessibilityLabel={tr('verlauf.chart.a11y', { titel: title, zeitraum: range })}
        height={bp === 's' ? 230 : 260}
        testID="verlauf-diagramm"
      />
      <AnalysisLegend analysis={analysis} />
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: tableOpen }} onPress={() => setTableOpen((v) => !v)} style={s.tableToggle} testID="verlauf-datentabelle-umschalten">
        <Text style={s.link}>{tableOpen ? `▾ ${tr('verlauf.datentabelle.zu')}` : `▸ ${tr('verlauf.datentabelle.auf')}`}</Text>
      </Pressable>
      {tableOpen ? <AnalysisTable data={data} analysis={analysis} person={who} /> : null}
    </View>
  )
  const detail = <AnalysisDetail data={data} entry={entry} analysis={analysis} person={who} />
  const owl = (
    <View style={s.owlBox} testID="verlauf-eule">
      <Text style={s.owlLabel}>{tr('verlauf.eule.label')}</Text>
      <Text style={s.owlText}>{analysisSentence(data, analysis, person, tr)}</Text>
    </View>
  )
  if (bp !== 'l') {
    return (
      <>
        {chartCard}
        {detail}
        {owl}
      </>
    )
  }
  return (
    <View style={s.raster}>
      <View style={s.rasterMain}>{chartCard}</View>
      <View style={s.rasterSide}>
        {detail}
        {owl}
      </View>
    </View>
  )
}

function AnalysisLegend({ analysis }: { readonly analysis: AnalysisMetric }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  if (analysis === 'tausend') {
    return (
      <View style={s.legend}>
        {(['netto', 'steuern', 'sozialversicherung'] as const).map((k) => (
          <View key={k} style={s.legendItem}>
            <SegmentSwatch kind={k} />
            <Text style={s.legendText}>{tr(`verlauf.segment.${k}`)}</Text>
          </View>
        ))}
      </View>
    )
  }
  if (analysis !== 'nettoReal') return null
  return (
    <View style={s.legend}>
      <View style={s.legendItem}>
        <SegmentSwatch kind="netto" />
        <Text style={s.legendText}>{tr('verlauf.auswertung.legende.real')}</Text>
      </View>
      <View style={s.legendItem}>
        <View style={s.legendLine} />
        <Text style={s.legendText}>{tr('verlauf.auswertung.legende.nominal')}</Text>
      </View>
    </View>
  )
}

type DetailPart = LabelValueRow | ReactElement

/** The rows of the picked year; a note where the year has no value, and why. */
function detailRows(data: YearHistoryResponseDto, entry: YearHistoryEntryDto, analysis: AnalysisMetric, person: HistoryPerson, tr: TFunction, s: ReturnType<typeof makeStyles>): DetailPart[] {
  const year = entry.year
  const a = analysisOf(data, year)
  const note = (key: string, text: string) => (
    <Text key={key} style={s.muted}>
      {text}
    </Text>
  )
  if (a === null) return [note('ohne', tr('verlauf.auswertung.ohneBescheid', { jahr: year }))]
  const minus = (n: number) => `− ${formatEuro(n)}`
  switch (analysis) {
    case 'nettoReal': {
      const real = realNetOf(data, entry, person)
      if (real === null) return [note('ohneIndex', tr('verlauf.auswertung.nettoReal.ohneIndex', { jahr: year }))]
      return [
        { label: tr('verlauf.auswertung.nettoReal.nominal'), value: formatEuro(real.nominal) },
        { label: tr('verlauf.auswertung.nettoReal.real', { bezug: real.referenceYear }), value: formatEuro(real.real), sum: true, testID: 'verlauf-auswertung-summe' },
        // The cold progression is the household's; one person's line would compare a different sum.
        ...(person === 'beide' ? [<RealFigureLine key="kalt" data={data} year={year} />] : []),
      ]
    }
    case 'tausend': {
      const extra = extraOf(a, person)
      if (extra === null) return [note('ohneLohn', tr('verlauf.auswertung.tausend.ohneLohn'))]
      return [
        { label: tr('verlauf.auswertung.tausend.mehrBrutto'), value: formatEuro(extra.extraEur) },
        { label: tr('verlauf.detail.lohnsteuer'), value: minus(extra.incomeTaxEur) },
        ...(extra.soliEur > 0 ? [{ label: tr('verlauf.detail.soli'), value: minus(extra.soliEur) }] : []),
        ...(extra.churchTaxEur > 0 ? [{ label: tr('verlauf.detail.kirchensteuer'), value: minus(extra.churchTaxEur) }] : []),
        { label: tr('verlauf.detail.sozialversicherung'), value: minus(extra.socialEur) },
        { label: tr('verlauf.auswertung.tausend.netto'), value: formatEuro(extra.netEur), sum: true, testID: 'verlauf-auswertung-summe' },
        note('belastung', tr('verlauf.auswertung.tausend.belastung', { quote: marginalBurden(extra) })),
        // Without the year's ceilings the contributions are the average rate: the figure says so.
        ...(extra.socialBasis === 'durchschnitt' ? [note('durchschnitt', tr('verlauf.auswertung.tausend.durchschnitt'))] : []),
      ]
    }
    case 'gesenkt':
      return a.waterfall === null ? [note('ohne', waterfallMissingText(a, tr))] : [<Waterfall key="wf" waterfall={a.waterfall} />]
    case 'splitting': {
      const point = coupleOf(data, year)
      if (point === null) return [note('keinPaar', tr('verlauf.auswertung.splitting.keinVergleich'))]
      const value = point.advantage.kind === 'exact' && typeof point.advantage.value === 'number' ? signedEuro(point.advantage.value) : point.advantage.range ? signedRangeText(point.advantage.range.from, point.advantage.range.to) : '–'
      return [
        { label: tr('verlauf.auswertung.splitting.vorteil'), value, sum: true, testID: 'verlauf-auswertung-summe' },
        { label: tr('verlauf.auswertung.splitting.erklaert'), value: tr(point.filedAs === 'zusammen' ? 'verlauf.detail.zusammen' : 'verlauf.detail.einzeln') },
        ...(point.approximate ? [note('etwa', tr('verlauf.auswertung.splitting.etwa'))] : []),
      ]
    }
    case 'wechselkurs': {
      const effect = exchangeOf(a, person)
      if (effect === null) return [note('ohneKurs', tr('verlauf.auswertung.wechselkurs.ohneVorjahr'))]
      return [
        { label: tr('verlauf.auswertung.wechselkurs.kurs', { jahr: year }), value: rateText(effect.rate) },
        { label: tr('verlauf.auswertung.wechselkurs.kurs', { jahr: year - 1 }), value: rateText(effect.previousRate) },
        { label: tr('verlauf.auswertung.wechselkurs.brutto'), value: signedEuro(effect.result.grossEur) },
        { label: tr('verlauf.detail.sozialversicherung'), value: signedEuro(-effect.result.socialEur) },
        { label: tr('verlauf.auswertung.wechselkurs.steuer'), value: signedEuro(-effect.result.taxEur) },
        { label: tr('verlauf.auswertung.wechselkurs.netto'), value: signedEuro(effect.result.netEur), sum: true, testID: 'verlauf-auswertung-summe' },
      ]
    }
    case 'proStunde': {
      const perHour = a.perHour
      if (perHour === null) return [note('ohne', waterfallMissingText(a, tr))]
      const rows: DetailPart[] = [
        { label: tr('verlauf.auswertung.proStunde.ersparnis'), value: formatEuro(perHour.savingEur) },
        { label: tr('verlauf.auswertung.proStunde.zeit'), value: perHour.activeMinutes === 0 ? '–' : durationText(perHour.activeMinutes, tr) },
      ]
      if (perHour.perHourEur === null) return [...rows, note('nicht', tr(perHour.activeMinutes === 0 ? 'verlauf.auswertung.proStunde.nichtGemessen' : 'verlauf.auswertung.proStunde.zuKurz', { jahr: year }))]
      return [...rows, { label: tr('verlauf.auswertung.proStunde.proStunde'), value: formatEuro(perHour.perHourEur), sum: true, testID: 'verlauf-auswertung-summe' }]
    }
  }
}

function AnalysisDetail({ data, entry, analysis, person }: { readonly data: YearHistoryResponseDto; readonly entry: YearHistoryEntryDto; readonly analysis: AnalysisMetric; readonly person: HistoryPerson }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const parts = detailRows(data, entry, analysis, person, tr, s)
  const assessed = analysisOf(data, entry.year) !== null
  const out: ReactElement[] = []
  let run: LabelValueRow[] = []
  const flush = () => {
    if (run.length > 0) out.push(<LabelValueRows key={`rows-${out.length}`} rows={run} style={s.detailRows} />)
    run = []
  }
  for (const part of parts) {
    if (isValidElement(part)) {
      flush()
      out.push(part)
    } else {
      run.push(part)
    }
  }
  flush()
  return (
    <View style={s.detail} testID="verlauf-auswertung-detail">
      <View style={s.detailHead}>
        <Text style={s.detailYear}>{entry.year}</Text>
        <Text style={[s.pill, assessed ? s.pillBescheid : s.pillOffen]}>{tr(assessed ? 'verlauf.stufe.bescheid' : 'verlauf.auswertung.stufeOhne')}</Text>
      </View>
      {out}
    </View>
  )
}

/**
 * What lowered the tax, as a waterfall in the order of the law (ADR-0126 §2): from the tax without any step down to
 * the assessed tax, each step a bar of its share. A step the Bescheid has no line for says „wie erklärt“.
 */
function Waterfall({ waterfall }: { readonly waterfall: ReductionWaterfallDto }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const start = Math.max(waterfall.withoutReductionsEur, 1)
  let remaining = waterfall.withoutReductionsEur
  const width = (n: number) => `${Math.max(0, Math.min(100, (n / start) * 100))}%` as const
  return (
    <View role="list" style={s.waterfall} testID="verlauf-wasserfall">
      <WaterfallRow label={tr('verlauf.auswertung.gesenkt.ohne')} value={formatEuro(waterfall.withoutReductionsEur)} bar={{ left: '0%', width: '100%' }} strong />
      {waterfall.steps.map((step) => {
        remaining -= step.amountEur
        const label = step.source === 'erklaerung' ? tr('verlauf.auswertung.gesenkt.wieErklaert', { schritt: stepLabel(step, tr) }) : stepLabel(step, tr)
        return <WaterfallRow key={step.key} label={label} value={`− ${formatEuro(step.amountEur)}`} bar={{ left: width(remaining), width: width(step.amountEur) }} step testID={`verlauf-wasserfall-${step.key}`} />
      })}
      <WaterfallRow label={tr('verlauf.auswertung.gesenkt.festgesetzt')} value={formatEuro(waterfall.assessedTaxEur)} bar={{ left: '0%', width: width(waterfall.assessedTaxEur) }} strong />
      <Text style={s.muted}>{tr('verlauf.auswertung.gesenkt.summe', { betrag: formatEuro(reductionTotal(waterfall.steps)) })}</Text>
    </View>
  )
}

function WaterfallRow({ label, value, bar, strong = false, step = false, testID }: { readonly label: string; readonly value: string; readonly bar: { readonly left: `${number}%`; readonly width: `${number}%` }; readonly strong?: boolean; readonly step?: boolean; readonly testID?: string }) {
  const t = useTheme()
  const s = makeStyles(t)
  return (
    <View role="listitem" style={s.waterfallRow} testID={testID}>
      <View style={s.line}>
        <Text style={[s.lineLabel, strong ? s.strong : null]}>{label}</Text>
        <Text style={[s.lineValue, strong ? s.strong : null]}>{value}</Text>
      </View>
      <View style={s.track} aria-hidden>
        <View style={[s.bar, step ? s.barStep : s.barTotal, { left: bar.left, width: bar.width }]} />
      </View>
    </View>
  )
}

/** The numbers behind the chart (ADR-0098 Umsetzung 3): every chart has one. */
function AnalysisTable({ data, analysis, person }: { readonly data: YearHistoryResponseDto; readonly analysis: AnalysisMetric; readonly person: HistoryPerson }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const dash = '–'
  const heads = [tr('verlauf.tabelle.jahr'), ...tableHeads(analysis, tr)]
  const rows = data.years.map((entry) => [String(entry.year), ...tableCells(data, entry, analysis, person, dash)])
  return (
    <ScrollView horizontal>
      <View role="table" accessibilityLabel={tr('verlauf.datentabelle.a11y', { titel: tr(`verlauf.auswertung.${analysis}.titel`) })} testID="verlauf-datentabelle">
        <View role="row" style={s.dataRow}>
          {heads.map((h) => (
            <Text key={h} role="columnheader" style={[s.dataCell, s.dataHead]}>
              {h}
            </Text>
          ))}
        </View>
        {rows.map((r) => (
          <View key={r[0]} role="row" style={s.dataRow}>
            {r.map((c, i) => (
              <Text key={heads[i]} role={i === 0 ? 'rowheader' : 'cell'} style={s.dataCell}>
                {c}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

function tableHeads(analysis: AnalysisMetric, tr: TFunction): string[] {
  switch (analysis) {
    case 'nettoReal':
      return [tr('verlauf.auswertung.nettoReal.nominal'), tr('verlauf.auswertung.legende.real')]
    case 'tausend':
      return [tr('verlauf.detail.lohnsteuer'), tr('verlauf.detail.sozialversicherung'), tr('verlauf.auswertung.tausend.netto')]
    case 'gesenkt':
      return [tr('verlauf.auswertung.gesenkt.ohne'), tr('verlauf.auswertung.gesenkt.festgesetzt'), tr('verlauf.auswertung.gesenkt.gespart')]
    case 'splitting':
      return [tr('verlauf.auswertung.splitting.vorteil')]
    case 'wechselkurs':
      return [tr('verlauf.auswertung.wechselkurs.kursKurz'), tr('verlauf.auswertung.wechselkurs.netto')]
    case 'proStunde':
      return [tr('verlauf.auswertung.proStunde.ersparnis'), tr('verlauf.auswertung.proStunde.zeit'), tr('verlauf.auswertung.proStunde.proStunde')]
  }
}

function tableCells(data: YearHistoryResponseDto, entry: YearHistoryEntryDto, analysis: AnalysisMetric, person: HistoryPerson, dash: string): string[] {
  const a = analysisOf(data, entry.year)
  switch (analysis) {
    case 'nettoReal': {
      const real = a === null ? null : realNetOf(data, entry, person)
      return real === null ? [dash, dash] : [formatEuro(real.nominal), formatEuro(real.real)]
    }
    case 'tausend': {
      const extra = extraOf(a, person)
      return extra === null ? [dash, dash, dash] : [formatEuro(extra.incomeTaxEur + extra.soliEur + extra.churchTaxEur), formatEuro(extra.socialEur), formatEuro(extra.netEur)]
    }
    case 'gesenkt': {
      const w = a?.waterfall ?? null
      return w === null ? [dash, dash, dash] : [formatEuro(w.withoutReductionsEur), formatEuro(w.assessedTaxEur), formatEuro(reductionTotal(w.steps))]
    }
    case 'splitting': {
      const point = a === null ? null : coupleOf(data, entry.year)
      if (point === null) return [dash]
      return [point.advantage.kind === 'exact' && typeof point.advantage.value === 'number' ? signedEuro(point.advantage.value) : point.advantage.range ? signedRangeText(point.advantage.range.from, point.advantage.range.to) : dash]
    }
    case 'wechselkurs': {
      const effect = exchangeOf(a, person)
      return effect === null ? [dash, dash] : [`${rateText(effect.previousRate)} → ${rateText(effect.rate)}`, signedEuro(effect.result.netEur)]
    }
    case 'proStunde': {
      const perHour = a?.perHour ?? null
      if (perHour === null) return [dash, dash, dash]
      return [formatEuro(perHour.savingEur), String(perHour.activeMinutes), perHour.perHourEur === null ? dash : formatEuro(perHour.perHourEur)]
    }
  }
}

function makeStyles(t: UiTheme) {
  const base = historyStyles(t)
  const raster: ViewStyle = { flexDirection: 'row', gap: t.space.s4, alignItems: 'flex-start' }
  const rasterMain: ViewStyle = { flex: 1, minWidth: 0 }
  const rasterSide: ViewStyle = { width: 300, gap: t.space.s3 }
  const legend: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.s3, rowGap: 4 }
  const legendItem: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 5 }
  const legendText: TextStyle = { ...t.type.caption, color: t.color.tinte2 }
  const legendLine: ViewStyle = { width: 14, height: 0, borderTopWidth: 2, borderTopColor: t.color.tinte }
  const tableToggle: ViewStyle = { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' }
  const link: TextStyle = { ...t.type.small, color: t.color.kiTinte }
  const dataRow: ViewStyle = { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.color.linieWeich }
  const dataCell: TextStyle = { ...t.type.meta, color: t.color.tinte, width: 112, paddingHorizontal: t.space.s2, paddingVertical: 6, fontVariant: ['tabular-nums'] }
  const dataHead: TextStyle = { color: t.color.tinte2, fontWeight: t.weight.schwer }
  const waterfall: ViewStyle = { gap: t.space.s2 }
  const waterfallRow: ViewStyle = { gap: 4 }
  const track: ViewStyle = { height: 8, borderRadius: 4, backgroundColor: t.color.linieWeich, overflow: 'hidden' }
  const bar: ViewStyle = { position: 'absolute', top: 0, bottom: 0, borderRadius: 4 }
  // What stays with the household is lime (Graphit); the tax is ink.
  const barStep: ViewStyle = { backgroundColor: t.color.funke, borderWidth: 1, borderColor: t.color.tinte2 }
  const barTotal: ViewStyle = { backgroundColor: t.color.tinte2 }
  return { ...base, raster, rasterMain, rasterSide, legend, legendItem, legendText, legendLine, tableToggle, link, dataRow, dataCell, dataHead, waterfall, waterfallRow, track, bar, barStep, barTotal }
}
