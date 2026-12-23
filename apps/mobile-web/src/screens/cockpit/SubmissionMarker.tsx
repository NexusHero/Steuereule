import { useState } from 'react'
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, DateInput, Feld, germanDateToIso, isoDateToGerman, useTheme, type UiTheme } from '@steuereule/ui'
import {
  getCockpitControllerGetCockpitSummaryQueryKey,
  getYearHistoryControllerGetQueryKey,
  isApiError,
  useSubmissionControllerSubmit,
  useSubmissionControllerWithdraw,
  type CockpitSubmissionDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { useApiFailureMessage } from '../../net/apiFailure'
import { todayIso } from '../../household/today'
import { DisclosureLabel } from '../../icons/Glyphs'
import { Icon } from '../../icons/Icon'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'

export interface SubmissionMarkerProps {
  readonly year: number
  readonly submission: CockpitSubmissionDto | null
  readonly filedInHistory?: boolean
  readonly onWithdrawn?: () => void
}

type Feedback = { readonly kind: 'ok' | 'error'; readonly text: string } | null

/**
 * „Ich habe die Erklärung abgegeben“ after printing (ADR-0098, product owner decision): the day the
 * user filed, today by default, marks the year as submitted, so the Verlauf shows it as „eingereicht ·
 * wartet auf Bescheid“; „Abgabe zurücknehmen“ while no Bescheid is recorded.
 */
export function SubmissionMarker({ year, submission, filedInHistory, onWithdrawn }: SubmissionMarkerProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const submit = useSubmissionControllerSubmit()
  const withdraw = useSubmissionControllerWithdraw()
  const confirmWithdraw = useConfirmAction('submissionWithdraw')
  const [dateText, setDateText] = useState(() => isoDateToGerman(todayIso()))
  const [feedback, setFeedback] = useState<Feedback>(null)
  // One line until it is needed: the date and the button fold out on a tap.
  const [open, setOpen] = useState(false)
  const failureMessage = useApiFailureMessage()

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(year) }),
      queryClient.invalidateQueries({ queryKey: getYearHistoryControllerGetQueryKey() }),
    ])

  function fail(text: string) {
    triggerSaveErrorHaptic()
    setFeedback({ kind: 'error', text })
  }

  async function markSubmitted() {
    setFeedback(null)
    const submittedOn = germanDateToIso(dateText)
    if (submittedOn === null) return fail(tr('cockpit.abgabeMarke.datumUngueltig'))
    let res
    try {
      res = await submit.mutateAsync({ jahr: year, data: { submittedOn } })
    } catch (error) {
      return fail(failureMessage(error, { validation: tr('cockpit.abgabeMarke.datumAusserhalb', { jahr: year }), conflict: tr('cockpit.abgabeMarke.schonBescheid', { jahr: year }), unknown: tr('cockpit.abgabeMarke.fehler') }))
    }
    setOpen(false)
    await refresh()
    setFeedback({ kind: 'ok', text: res.data.replacedPrevious ? tr('cockpit.abgabeMarke.ersetzt') : tr('cockpit.abgabeMarke.gespeichert') })
  }

  async function undo() {
    setFeedback(null)
    try {
      if (!submission?.versionId) {
        await refresh()
        return fail(tr('cockpit.abgabeMarke.standGeaendert'))
      }
      await withdraw.mutateAsync({ jahr: year, params: { versionId: submission.versionId } })
    } catch (error) {
      if (isApiError(error) && error.code === 'SUBMISSION_VERSION_CHANGED') {
        await refresh()
        return fail(tr('cockpit.abgabeMarke.standGeaendert'))
      }
      return fail(failureMessage(error, { conflict: tr('cockpit.abgabeMarke.zuruecknehmenBescheid'), unknown: tr('cockpit.abgabeMarke.fehler') }))
    }
    // Leave the read-only view before the refresh moves this form back to the editable year.
    onWithdrawn?.()
    await refresh()
    // Who takes the filing back is at this very step: the date and the button are there again, not folded away.
    setOpen(true)
    setFeedback({ kind: 'ok', text: tr('cockpit.abgabeMarke.zurueckgenommen') })
  }

  // Keep the component mounted while the two queries refresh in either order.
  if (!submission && filedInHistory) return null

  const status =
    feedback === null ? null : (
      <Text style={feedback.kind === 'ok' ? s.ok : s.error} accessibilityLiveRegion="polite" {...(feedback.kind === 'error' ? { accessibilityRole: 'alert' as const } : {})} testID="cockpit-abgabe-marke-status">
        {feedback.text}
      </Text>
    )

  const entry = <>
    <Feld label={tr('cockpit.abgabeMarke.datum')}>
      <DateInput
        showFormatHint={false}
        value={dateText}
        onChange={setDateText}
        calendarLabel={tr('datum.kalender')}
        min={`${year + 1}-01-01`}
        max={todayIso()}
        accessibilityLabel={tr('cockpit.abgabeMarke.datum')}
        testID="cockpit-abgabe-datum"
      />
    </Feld>
    <Button onPress={() => void markSubmitted()} disabled={submit.isPending || withdraw.isPending} testID="cockpit-abgabe-abgegeben">
      {submission ? tr('correction.confirm') : tr('cockpit.abgabeMarke.cta')}
    </Button>
  </>

  if (submission !== null) {
    const assessed = submission.status === 'bescheid' || submission.status === 'abgeschlossen'
    return (
      <Card testID="cockpit-abgabe-marke">
        <View style={s.box}>
          <Text style={s.heading}>{tr('cockpit.abgabeMarke.eingereichtTitel')}</Text>
          <Text style={s.body} testID="cockpit-abgabe-marke-stand">
            {tr(assessed ? 'cockpit.abgabeMarke.eingereichtMitBescheid' : 'cockpit.abgabeMarke.eingereicht', { datum: isoDateToGerman(submission.submittedOn) })}
          </Text>
          <Text style={s.body}>{assessed || !submission.withdrawable ? tr('correction.after') : tr('correction.before')}</Text>
          {submission.withdrawable && <>
            <Button variant="leise" testID="cockpit-correction" disabled={submit.isPending || withdraw.isPending} onPress={() => setOpen(!open)}>
              {open ? tr('correction.cancel') : tr('correction.action')}
            </Button>
            {open && <><Text style={s.body}>{tr('correction.note')}</Text>{entry}</>}
          </>}
          {submission.withdrawable && !open ? (
            <Button variant="ghost" onPress={() => confirmWithdraw.ask(() => void undo(), { jahr: year })} disabled={withdraw.isPending} testID="cockpit-abgabe-zuruecknehmen">
              {tr('cockpit.abgabeMarke.zuruecknehmen')}
            </Button>
          ) : null}
          {status}
        </View>
        {confirmWithdraw.dialog}
      </Card>
    )
  }

  return (
    <Card testID="cockpit-abgabe-marke">
      <View style={s.box}>
        <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((v) => !v)} style={s.toggle} testID="cockpit-abgabe-marke-toggle">
          <Icon name="calendar" />
          <DisclosureLabel open={open} style={s.heading}>{tr('cockpit.abgabeMarke.titel')}</DisclosureLabel>
        </Pressable>
        {open ? (
          <>
            <Text style={s.body}>{tr('cockpit.abgabeMarke.text', { jahr: year })}</Text>
            {entry}
          </>
        ) : null}
        {status}
      </View>
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const box: ViewStyle = { gap: t.space.s2 }
  // 44 px keeps the fold-out a comfortable touch target.
  const toggle: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: t.space.s2, minHeight: 44 }
  const heading: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
  const body: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  const ok: TextStyle = { ...t.type.small, color: t.color.ok }
  const error: TextStyle = { ...t.type.small, color: t.color.fehler }
  return { box, toggle, heading, body, ok, error }
}
