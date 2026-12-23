import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, DateInput, Feld, germanDateToIso, Input, isoDateToGerman, useTheme, type UiTheme } from '@steuereule/ui'
import {
  invalidateTaxYear,
  usePrepaymentControllerGet,
  usePrepaymentControllerPut,
  type PrepaymentProposalDto,
  type PrepaymentStateDto,
} from '@steuereule/api-client'
import { asCents, euroFromCents, formatEuro, formatEuroRange, prepaymentDueDates } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { CalendarEntryButton } from './CalendarEntryButton'
import { InlineLoadFailure } from '../../forms/InlineLoadFailure'
import { LetterDraftCard } from './LetterDraftCard'
import { parseGermanCents, wageInputText } from '../../forms/germanNumber'

const dateDe = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** The estimate's range in whole euros, as the letter states it. */
const rangeText = (range: { readonly from: number; readonly to: number } | undefined) => (range === undefined ? '' : formatEuroRange(Math.round(range.from), Math.round(range.to)))

export interface PrepaymentPanelProps {
  readonly taxYear: number
  readonly testID?: string
}

/**
 * The notice on income tax prepayments of a year and the proposal to adjust them (§ 37 Abs. 3 EStG,
 * ADR-0119): the four amounts and the date of the notice, the next due date for the calendar, and, when
 * the estimate lies 400 € away, the new amount of each open date with the application to send. The
 * proposal is the server's (the core's); the panel only shows it.
 */
export function PrepaymentPanel({ taxYear, testID = 'vorauszahlungen' }: PrepaymentPanelProps) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const s = makeStyles(t)
  const query = usePrepaymentControllerGet(taxYear)
  if (query.isPending) return <Text style={s.note}>{tr('vorauszahlungen.laden')}</Text>
  if (query.isError) return <InlineLoadFailure what={tr('vorauszahlungen.laden')} error={query.error} onRetry={() => void query.refetch()} testID={`${testID}-ladefehler`} />
  const state = query.data.data
  return (
    <View style={s.panel} testID={testID}>
      {/* Keyed by the year only: the read after a save must not remount the form and drop its „Gespeichert“. */}
      <NoticeForm key={taxYear} taxYear={taxYear} state={state} testID={testID} />
      {state.nextDueDate.startsWith(`${taxYear}-`) && (
        <View style={s.row}>
          <Text style={s.body} testID={`${testID}-naechster-termin`}>
            {tr('vorauszahlungen.naechsterTermin', { datum: dateDe(state.nextDueDate) })}
          </Text>
          <CalendarEntryButton
            entry={{
              uid: `vorauszahlung-${state.nextDueDate}@steuereule`,
              day: state.nextDueDate,
              title: tr('vorauszahlungen.kalender.titel'),
              description: tr('vorauszahlungen.kalender.text'),
              remindDaysBefore: [7, 1],
            }}
            fileName={`steuereule-vorauszahlung-${state.nextDueDate}`}
            testID={`${testID}-kalender`}
          />
        </View>
      )}
      <ProposalView state={state} testID={testID} />
    </View>
  )
}

function NoticeForm({ taxYear, state, testID }: { readonly taxYear: number; readonly state: PrepaymentStateDto; readonly testID: string }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const s = makeStyles(t)
  const queryClient = useQueryClient()
  const put = usePrepaymentControllerPut()
  const [dateText, setDateText] = useState(isoDateToGerman(state.notice?.noticeDate ?? ''))
  const [amounts, setAmounts] = useState<string[]>(() => [0, 1, 2, 3].map((i) => wageInputText(state.notice?.amountsEur[i])))
  const [feedback, setFeedback] = useState<'gespeichert' | 'ungueltig' | 'speicherFehler' | null>(null)
  const dates = prepaymentDueDates(taxYear)

  const paid = state.paidInInterviewEur
  const total = state.noticeTotalEur
  const parsed = amounts.map((text) => {
    const cents = parseGermanCents(text)
    return cents !== null && Number.isSafeInteger(cents) && cents <= 10_000_000_000 ? euroFromCents(asCents(cents)) : null
  })
  const noticeDate = dateText.trim() === '' ? null : germanDateToIso(dateText)
  const unchanged = noticeDate === state.notice?.noticeDate && (noticeDate !== null || dateText.trim() === '') &&
    parsed.every((value, i) => value !== null && value === state.notice?.amountsEur[i])

  function save(replacePaidEur?: number) {
    if (parsed.some((amount, i) => amount === null && amounts[i]!.trim() !== '') || (dateText.trim() !== '' && noticeDate === null)) {
      setFeedback('ungueltig')
      return
    }
    setFeedback(null)
    put
      .mutateAsync({ jahr: taxYear, data: { noticeDate, amountsEur: parsed, ...(replacePaidEur !== undefined ? { replacePaidEur } : {}) } })
      .then(() => {
        setFeedback('gespeichert')
        return invalidateTaxYear(queryClient, taxYear)
      })
      .catch(() => {
        setFeedback('speicherFehler')
        if (replacePaidEur !== undefined) void invalidateTaxYear(queryClient, taxYear)
      })
  }

  return (
    <View style={s.form}>
      <Feld label={tr('vorauszahlungen.bescheid.datum')}>
        <DateInput value={dateText} onChange={(text) => { setFeedback(null); setDateText(text) }} calendarLabel={tr('datum.kalender')} accessibilityLabel={tr('vorauszahlungen.bescheid.datum')} testID={`${testID}-datum`} />
      </Feld>
      <Text style={s.note}>{tr('vorauszahlungen.bescheid.betragHinweis')}</Text>
      {dates.map((date, i) => (
        <Feld key={date} label={tr('vorauszahlungen.bescheid.termin', { datum: dateDe(date) })}>
          <Input
            type="decimal"
            mono
            value={amounts[i]!}
            onChange={(text) => { setFeedback(null); setAmounts((current) => current.map((old, j) => (j === i ? text : old))) }}
            placeholder={tr('vorauszahlungen.bescheid.platzhalter')}
            onSubmit={() => save()}
            accessibilityLabel={tr('vorauszahlungen.bescheid.termin', { datum: dateDe(date) })}
            testID={`${testID}-betrag-${i + 1}`}
          />
        </Feld>
      ))}
      <Button onPress={() => save()} disabled={put.isPending} testID={`${testID}-speichern`}>
        {tr('vorauszahlungen.bescheid.speichern')}
      </Button>
      {feedback === null ? null : (
        <Text style={feedback === 'gespeichert' ? s.note : s.error} accessibilityRole={feedback === 'gespeichert' ? undefined : 'alert'} testID={`${testID}-rueckmeldung`}>
          {tr(`vorauszahlungen.bescheid.${feedback}`)}
        </Text>
      )}
      {paid !== undefined && total !== undefined && unchanged && (
        <Card>
          <View style={s.form}>
            <Text style={s.body} accessibilityRole="alert" testID={`${testID}-abweichung`}>
              {tr('vorauszahlungen.bescheid.abweichung', { bezahlt: formatEuro(paid), summe: formatEuro(total) })}
            </Text>
            <Button disabled={put.isPending} onPress={() => save(paid)} testID={`${testID}-uebernehmen`}>
              {tr('vorauszahlungen.bescheid.uebernehmen', { summe: formatEuro(total) })}
            </Button>
          </View>
        </Card>
      )}
    </View>
  )
}

function ProposalView({ state, testID }: { readonly state: PrepaymentStateDto; readonly testID: string }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const s = makeStyles(t)
  const proposal: PrepaymentProposalDto = state.proposal
  if (proposal.kind === 'open') return <Text style={s.note} testID={`${testID}-vorschlag`}>{tr(`vorauszahlungen.offen.${proposal.reason}`)}</Text>
  if (proposal.kind === 'none') {
    return (
      <Text style={s.body} testID={`${testID}-vorschlag`}>
        {tr(`vorauszahlungen.keine.${proposal.reason}`, { erwartet: rangeText(proposal.expectedTax) })}
      </Text>
    )
  }
  const kind = proposal.kind
  return (
    <Card variant="default" testID={`${testID}-vorschlag`}>
      <Text style={s.heading} accessibilityRole="header">
        {tr(`vorauszahlungen.vorschlag.${kind}`)}
      </Text>
      <Text style={s.body}>
        {tr(kind === 'reduce' ? 'vorauszahlungen.vorschlag.textReduce' : 'vorauszahlungen.vorschlag.textIncrease', {
          jahr: state.year,
          erwartet: rangeText(proposal.expectedTax),
          festgesetzt: formatEuro(proposal.fixedEur ?? 0),
          ziel: formatEuro(proposal.targetEur ?? 0),
        })}
      </Text>
      {proposal.belowMinimum ? <Text style={s.note}>{tr('vorauszahlungen.vorschlag.unterMindest')}</Text> : null}
      <View style={s.dates} testID={`${testID}-termine`}>
        {(proposal.dates ?? [])
          .filter((date) => date.open)
          .map((date) => (
            <Text key={date.date} style={s.figure} testID={`${testID}-termin-${date.date}`}>
              {tr('vorauszahlungen.vorschlag.termin', { datum: dateDe(date.date), neu: formatEuro(date.proposedEur), bisher: formatEuro(date.fixedEur) })}
            </Text>
          ))}
      </View>
      {state.projectedFromMonths === null ? null : <Text style={s.note}>{tr('vorauszahlungen.vorschlag.hochgerechnet', { count: state.projectedFromMonths })}</Text>}
      {state.letter === null ? null : (
        <LetterDraftCard
          title={tr('vorauszahlungen.vorschlag.schreibenTitel')}
          hint={tr('vorauszahlungen.vorschlag.schreibenHinweis')}
          letter={state.letter}
          fileName={`vorauszahlungen-${state.year}-${kind === 'reduce' ? 'herabsetzung' : 'erhoehung'}`}
          testID={`${testID}-schreiben`}
        />
      )}
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  return {
    panel: { gap: t.space.s4 } as ViewStyle,
    form: { gap: t.space.s3 } as ViewStyle,
    row: { gap: t.space.s1 } as ViewStyle,
    dates: { gap: t.space.s1, marginVertical: t.space.s2 } as ViewStyle,
    heading: { ...t.type.bodyStrong, color: t.color.tinte } as TextStyle,
    body: { ...t.type.body, color: t.color.tinte } as TextStyle,
    figure: { ...t.type.body, color: t.color.tinte, fontVariant: ['tabular-nums'] } as TextStyle,
    note: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    error: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
