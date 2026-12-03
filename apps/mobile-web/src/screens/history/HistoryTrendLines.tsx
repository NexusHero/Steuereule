import { Fragment } from 'react'
import { Text, View, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import type { YearHistoryResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { usePositionLabel } from '../shared/positionLabels'
import { InsightLine } from './InsightLine'
import { historyStyles } from './historyStyles'
import { realFigures, refundWaitLines, statisticsLines, taxRateWhy, unusualLines } from './historyTrends'

/**
 * The insights of ADR-0120 that hang at one figure: each is a line (hidden when the API sends nothing for the
 * year) whose derivation opens on a tap. Their words and numbers are made in `historyTrends.ts`.
 */

/** „Warum?“ at the Steuerquote of a Bescheid year: tariff, income, deductions, other. */
export function TaxRateWhyLine({ data, year }: { readonly data: YearHistoryResponseDto; readonly year: number }) {
  const { t: tr } = useTranslation(APP_NS)
  const insight = taxRateWhy(data.trends, year, tr)
  return insight === null ? null : <InsightLine insight={insight} testID={`verlauf-warum-${year}`} />
}

/** Gross and net in the prices of the newest year, with the cold progression in its derivation, at the Brutto → Netto detail. */
export function RealFigureLine({ data, year }: { readonly data: YearHistoryResponseDto; readonly year: number }) {
  const { t: tr } = useTranslation(APP_NS)
  const insight = realFigures(data.trends, year, tr)
  return insight === null ? null : <InsightLine insight={insight} testID={`verlauf-real-${year}`} />
}

/** „Im Schnitt deiner Lohnklasse“ at the work expenses of each person the API has a hint for. */
export function StatisticsLines({ data, year, people }: { readonly data: YearHistoryResponseDto; readonly year: number; readonly people: readonly ('A' | 'B')[] }) {
  const { t: tr } = useTranslation(APP_NS)
  const twoPeople = data.years.some((y) => y.persons.includes('B'))
  const lines = statisticsLines(data.trends, year, people, twoPeople, tr)
  return (
    <>
      {lines.map((l) => (
        <InsightLine key={l.person} insight={l.insight} testID={`verlauf-statistik-${year}-${l.person}`} />
      ))}
    </>
  )
}

/** On a year's page, one line per position the tax office often asks about; value, median and years on a tap. */
export function UnusualPositionNotes({ data, year }: { readonly data: YearHistoryResponseDto; readonly year: number }) {
  const { t: tr } = useTranslation(APP_NS)
  const label = usePositionLabel()
  const lines = unusualLines(data.trends, year, (position) => label(position, tr('verlauf.einblick.auffaellig.positionSonst')), tr)
  if (lines.length === 0) return null
  return (
    <View testID={`verlauf-auffaellig-${year}`}>
      {lines.map((l) => (
        <InsightLine key={l.position} insight={l.insight} testID={`verlauf-auffaellig-${year}-${l.position}`} />
      ))}
    </View>
  )
}

/** On the Unterlagen page, under the time to the Bescheid: how long each refund lay with the tax office, and the way to the Freibetrag. */
export function RefundWaitCard({ data, onOpenAllowance }: { readonly data: YearHistoryResponseDto; readonly onOpenAllowance?: (() => void) | undefined }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const lines = refundWaitLines(data.trends, tr)
  if (lines.length === 0) return null
  return (
    <View style={s.card} testID="verlauf-unterlagen-wartezeit">
      <Text style={s.cardTitle} accessibilityRole="header">
        {tr('verlauf.einblick.wartezeit.titel')}
      </Text>
      {lines.map((l) => (
        <Fragment key={l.year}>
          <InsightLine insight={l.insight} testID={`verlauf-unterlagen-wartezeit-${l.year}`} />
          {l.allowance !== null ? (
            <View style={s.allowance} testID={`verlauf-unterlagen-freibetrag-${l.year}`}>
              <Text style={s.hint}>{l.allowance}</Text>
              {onOpenAllowance ? (
                <Button variant="ghost" onPress={onOpenAllowance} testID={`verlauf-unterlagen-freibetrag-link-${l.year}`}>
                  {tr('verlauf.einblick.wartezeit.zumFreibetrag')}
                </Button>
              ) : null}
            </View>
          ) : null}
        </Fragment>
      ))}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const base = historyStyles(t)
  const allowance: ViewStyle = { gap: t.space.s2, alignItems: 'flex-start' }
  return { ...base, allowance }
}
