import { ScrollView, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { lazy, Suspense, useState } from 'react'
import { Button, Card, useBreakpoint, useTheme, type UiTheme } from '@steuereule/ui'
import { useYearPreviewControllerGet, type YearEndLeverDto, type YearPreviewDto } from '@steuereule/api-client'
import { formatEuro, formatEuroRange } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { formatDateIn } from '../../i18n/localeFormat'
import { runningTaxYear } from '../../config/taxYear'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { LoadFailedState, LoadingState } from '../shared/ScreenState'
import { resultFigure } from '../shared/resultFigure'
import { screenHeaderStyles } from '../../forms/screenStyles'

const MonthlyPlanner = lazy(() => import('./MonthlyPlanner'))

export interface YearPreviewScreenProps {
  readonly taxYear?: number
  readonly onBack?: () => void
}

/**
 * „Vorschau“ of the running tax year (ADR-0129): the estimate as of today, what of it rests on last year's
 * values, and what still lowers the tax before the year ends. Every figure is the server's; the screen
 * only shows it.
 */
export function YearPreviewScreen({ taxYear = runningTaxYear(), onBack }: YearPreviewScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const header = screenHeaderStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const query = useYearPreviewControllerGet(taxYear)
  const [planning, setPlanning] = useState(false)
  if (query.isPending) return <LoadingState bp={bp} label={tr('vorschau.laden')} />
  if (query.isError) return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} testID="vorschau-fehler" />
  const preview = query.data.data
  return (
    <ScrollView contentContainerStyle={bp === 's' ? t.layout.flow.narrow : t.layout.flow.wide} testID="screen-container">
      <View style={header.headerRow}>{onBack ? <BackButton accessibilityLabel={tr('vorschau.zurueck')} onPress={onBack} /> : <BackButtonSpacer />}</View>
      <Text style={header.heading} accessibilityRole="header">
        {tr('vorschau.titel', { jahr: preview.taxYear })}
      </Text>
      {preview.planning && <>
        <Button testID="plan-toggle" variant="leise" onPress={() => setPlanning(!planning)}>{tr('monthly.title')}</Button>
        {planning && <Suspense fallback={<Text>{tr('vorschau.laden')}</Text>}>
          <MonthlyPlanner key={taxYear} preview={preview} refresh={() => void query.refetch()} />
        </Suspense>}
      </>}
      <PreviewBody preview={preview} />
    </ScrollView>
  )
}

function PreviewBody({ preview }: { readonly preview: YearPreviewDto }) {
  const t = useTheme()
  const s = makeStyles(t)
  const header = screenHeaderStyles(t)
  const { t: tr, i18n } = useTranslation(APP_NS)
  const day = (iso: string) => formatDateIn(i18n.language, new Date(`${iso}T12:00:00`), { day: 'numeric', month: 'long', year: 'numeric' })
  const { estimate } = preview
  return (
    <View style={s.stack}>
      <Text style={header.help}>{tr('vorschau.hilfe', { datum: day(preview.asOf), jahr: preview.taxYear })}</Text>

      <Card variant="default" testID="vorschau-schaetzung">
        {estimate.kind === 'spanne' && estimate.result !== undefined ? (
          <>
            <Text style={s.eyebrow}>{tr(`vorschau.ergebnis.${resultFigure(estimate.result, tr).side}`)}</Text>
            <Text style={s.figure} testID="vorschau-betrag">
              {resultFigure(estimate.result, tr).value}
            </Text>
            <Text style={s.note}>{tr('vorschau.ergebnis.schaetzung')}</Text>
          </>
        ) : (
          <Text style={s.body} testID="vorschau-ohne-schaetzung">
            {estimate.kind === 'offen' ? tr('vorschau.offen', { count: estimate.missing?.length ?? 0, jahr: preview.taxYear }) : tr('vorschau.nichtMoeglich')}
          </Text>
        )}
      </Card>

      <Card variant="default" testID="vorschau-grundlage">
        <Text style={s.cardTitle} accessibilityRole="header">
          {tr('vorschau.grundlage.titel')}
        </Text>
        {preview.standIns.length === 0 ? (
          <Text style={s.body}>{tr('vorschau.grundlage.eigen', { jahr: preview.taxYear })}</Text>
        ) : (
          <>
            <Text style={s.body}>{tr('vorschau.grundlage.vorjahr', { jahr: preview.taxYear, vorjahr: preview.basedOnYear })}</Text>
            {preview.standIns.map((part) => (
              <Text key={part} style={s.item} testID={`vorschau-vorjahr-${part}`}>
                {tr(`vorschau.teil.${part}`)}
              </Text>
            ))}
            <Text style={s.note}>{tr('vorschau.grundlage.nichtGespeichert', { jahr: preview.taxYear })}</Text>
          </>
        )}
      </Card>

      {estimate.kind === 'spanne' ? (
        <View style={s.stack} testID="vorschau-hebel">
          <Text style={s.cardTitle} accessibilityRole="header">
            {tr('vorschau.hebel.titel', { datum: day(preview.deadline) })}
          </Text>
          {preview.levers.length === 0 ? <Text style={s.body}>{tr('vorschau.hebel.keine')}</Text> : null}
          {preview.levers.map((lever) => (
            <LeverCard key={lever.id} lever={lever} deadline={day(preview.deadline)} />
          ))}
          {estimate.jointAssessment === true ? <Text style={s.note}>{tr('vorschau.hebel.gemeinsam')}</Text> : null}
          {preview.levers.length > 0 ? <Text style={s.note}>{tr('vorschau.hebel.ohneZuschlaege')}</Text> : null}
        </View>
      ) : null}
    </View>
  )
}

const saving = (range: { readonly from: number; readonly to: number } | undefined) => (range === undefined ? '' : formatEuroRange(range.from, range.to))

function LeverCard({ lever, deadline }: { readonly lever: YearEndLeverDto; readonly deadline: string }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  return (
    <Card variant="default" testID={`vorschau-hebel-${lever.id}`}>
      <Text style={s.leverTitle}>{tr(`vorschau.hebel.${lever.id}.titel`)}</Text>
      {lever.id === 'altersvorsorge' ? (
        <Text style={s.body}>
          {tr('vorschau.hebel.altersvorsorge.text', { hoechst: formatEuro(lever.capEur ?? 0), frei: formatEuro(lever.roomEur ?? 0), extra: formatEuro(lever.extraEur ?? 0), ersparnis: saving(lever.saving) })}
        </Text>
      ) : null}
      {lever.id === 'haushalt' ? (
        <>
          {(lever.craftsmen?.roomEur ?? 0) > 0 ? (
            <Text style={s.body}>{tr('vorschau.hebel.haushalt.handwerker', { frei: formatEuro(lever.craftsmen?.roomEur ?? 0), ausgabe: formatEuro(lever.craftsmen?.spendForRoomEur ?? 0) })}</Text>
          ) : null}
          {(lever.services?.roomEur ?? 0) > 0 ? (
            <Text style={s.body}>{tr('vorschau.hebel.haushalt.dienste', { frei: formatEuro(lever.services?.roomEur ?? 0), ausgabe: formatEuro(lever.services?.spendForRoomEur ?? 0) })}</Text>
          ) : null}
          <Text style={s.note}>{tr('vorschau.hebel.haushalt.bedingung', { datum: deadline })}</Text>
        </>
      ) : null}
      {lever.id === 'pauschale' ? <Text style={s.body}>{tr('vorschau.hebel.pauschale.text', { luecke: formatEuro(lever.gapEur ?? 0), pauschale: formatEuro(lever.lumpSumEur ?? 0) })}</Text> : null}
      {lever.id === 'spende' ? <Text style={s.body}>{tr('vorschau.hebel.spende.text', { betrag: formatEuro(lever.exampleEur ?? 0), ersparnis: saving(lever.saving) })}</Text> : null}
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const stack: ViewStyle = { gap: t.space.s4 }
  const eyebrow: TextStyle = { ...t.type.label, color: t.color.tinte2 }
  const figure: TextStyle = { ...t.type.title, color: t.color.tinte, fontVariant: ['tabular-nums'] }
  const cardTitle: TextStyle = { ...t.type.subhead, color: t.color.tinte }
  const leverTitle: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
  const body: TextStyle = { ...t.type.body, color: t.color.tinte, fontVariant: ['tabular-nums'] }
  const item: TextStyle = { ...t.type.body, color: t.color.tinte, paddingLeft: t.space.s3 }
  const note: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  return { stack, eyebrow, figure, cardTitle, leverTitle, body, item, note }
}
