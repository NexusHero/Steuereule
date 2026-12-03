import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useBreakpoint, useTheme } from '@steuereule/ui'
import type { YearHistoryResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { HistoryChart } from './HistoryChart'
import { GroupTable } from './HistoryGroups'
import { CoupleNote } from './HistoryYearInsights'
import { InsightLine } from './InsightLine'
import { historyStyles } from './historyStyles'
import { balanceModel, coupleChart, coupleTable, pensionModel } from './historyTrends'

/**
 * The insights of „Entwicklung“ that are series or sums over the years (ADR-0120): the couple's advantage per year, the
 * balance, the room for retirement provisions of the picked year. Each card is there only when the API sent something for it.
 */
export function HistoryInsightCards({ data, selectedYear }: { readonly data: YearHistoryResponseDto; readonly selectedYear: number }) {
  return (
    <>
      <CoupleSeriesCard data={data} />
      <BalanceCard data={data} />
      <PensionRoomCard data={data} year={selectedYear} />
    </>
  )
}

/** The existing comparison per year as a series; a year picked in the chart opens that year's comparison. */
function CoupleSeriesCard({ data }: { readonly data: YearHistoryResponseDto }) {
  const t = useTheme()
  const s = historyStyles(t)
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const [selected, setSelected] = useState<number | null>(null)
  const model = coupleChart(data.trends, tr)
  if (model === null) return null
  const title = tr('verlauf.einblick.paare.titel')
  const years = model.columns.map((c) => c.year)
  const table = coupleTable(data.trends, tr)
  return (
    <View style={s.card} testID="verlauf-paare-serie">
      <Text style={s.cardTitle} accessibilityRole="header">
        {title}
      </Text>
      <Text style={s.sub}>{tr('verlauf.einblick.paare.sub')}</Text>
      <HistoryChart
        model={model}
        selectedYear={selected}
        onSelectYear={setSelected}
        accessibilityLabel={tr('verlauf.chart.a11y', { titel: title, zeitraum: `${years[0]}–${years[years.length - 1]}` })}
        height={bp === 's' ? 190 : 220}
        testID="verlauf-paare-serie-diagramm"
      />
      {selected !== null ? <CoupleNote data={data} year={selected} /> : null}
      <GroupTable title={title} heads={table.heads} rows={table.rows} testID="verlauf-paare-serie-tabelle" />
    </View>
  )
}

/** Tax paid by Bescheid (exact), estimates apart as a range, refunds, back payments, and the owl's effect since its first confirmed draft. */
function BalanceCard({ data }: { readonly data: YearHistoryResponseDto }) {
  const t = useTheme()
  const s = historyStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const model = balanceModel(data.trends, tr)
  if (model === null) return null
  return (
    <View style={s.card} testID="verlauf-bilanz">
      <Text style={s.cardTitle} accessibilityRole="header">
        {tr('verlauf.einblick.bilanz.titel')}
      </Text>
      {model.lines.map((l) => (
        <View key={l.label} style={s.line}>
          <Text style={s.lineLabel}>{l.label}</Text>
          <Text style={s.lineValue}>{l.value}</Text>
        </View>
      ))}
      {model.owl !== null ? (
        <View style={s.owlBox} testID="verlauf-bilanz-eule">
          <Text style={s.owlLabel}>{tr('verlauf.eule.label')}</Text>
          <Text style={s.owlText}>{model.owl}</Text>
        </View>
      ) : null}
      <InsightLine insight={model.derivation} testID="verlauf-bilanz-rechnung" />
    </View>
  )
}

/** The room under the cap of the basic provisions in the picked year, and for an open year what 1.000 € more would bring. */
function PensionRoomCard({ data, year }: { readonly data: YearHistoryResponseDto; readonly year: number }) {
  const t = useTheme()
  const s = historyStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const model = pensionModel(data.trends, year, tr)
  if (model === null) return null
  return (
    <View style={s.card} testID="verlauf-rente">
      <Text style={s.cardTitle} accessibilityRole="header">
        {tr('verlauf.einblick.rente.titel', { jahr: year })}
      </Text>
      {model.rooms.map((r) => {
        const id = r.person === null ? `verlauf-rente-${year}` : `verlauf-rente-${year}-${r.person}`
        return (
          <View key={r.person ?? 'joint'}>
            <InsightLine insight={r.main} testID={id} />
            {r.whatIf !== null ? <InsightLine insight={r.whatIf} testID={`verlauf-rente-mehr-${id.slice('verlauf-rente-'.length)}`} /> : null}
          </View>
        )
      })}
      {model.unavailable.map((u) => (
        <Text key={u.person ?? 'joint'} style={s.muted} testID={`verlauf-rente-fehlt-${year}-${u.person ?? 'beide'}`}>
          {u.text}
        </Text>
      ))}
    </View>
  )
}
