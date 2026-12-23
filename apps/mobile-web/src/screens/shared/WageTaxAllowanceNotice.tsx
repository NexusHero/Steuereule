import { useState } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, isoDateToGerman, useTheme, type UiTheme } from '@steuereule/ui'
import { formatEuro } from '@steuereule/core'
import {
  getWageTaxAllowanceControllerGetQueryKey,
  useWageTaxAllowanceControllerRecord,
  useWageTaxAllowanceControllerRemove,
  type WageTaxAllowanceDto,
} from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { formatDateIn } from '../../i18n/localeFormat'
import { useApiFailureMessage } from '../../net/apiFailure'
import { useConfirmAction } from '../../confirm/useConfirmAction'
import { triggerSaveErrorHaptic } from '../../forms/saveFeedback'

export interface WageTaxAllowanceNoticeProps {
  /** The cockpit's year (the API speaks about it until 30 November, then about the next). */
  readonly year: number
  readonly allowance: WageTaxAllowanceDto | null
}

type Feedback = { readonly kind: 'ok' | 'error'; readonly text: string } | null

/** The monthly range in whole euros, outward: the low end down, the high end up, so it holds the computed one. */
function monthlyRange(range: { readonly from: number; readonly to: number }): { readonly from: number; readonly to: number } {
  return { from: Math.floor(range.from), to: Math.ceil(range.to) }
}

/**
 * The Lohnsteuer-Ermäßigung (#650, § 39a EStG): with a Freibetrag the money of high Werbungskosten comes
 * every month instead of with the refund of the next year. The card says the range per month, the basis,
 * and the duty to file before the user applies (§ 46 Abs. 2 Nr. 4 EStG); once the user marks the
 * application, the app remembers its years and says in the last one that it runs out. Under the
 * Antragsgrenze, without a basis or outside the application window nothing is offered.
 */
export function WageTaxAllowanceNotice({ year, allowance }: WageTaxAllowanceNoticeProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr, i18n } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const record = useWageTaxAllowanceControllerRecord()
  const remove = useWageTaxAllowanceControllerRemove()
  const confirmForget = useConfirmAction('wageTaxAllowanceForget')
  const failureMessage = useApiFailureMessage()
  const [feedback, setFeedback] = useState<Feedback>(null)

  if (allowance === null) return null
  const recorded = allowance.recorded
  const suggestion = allowance.state === 'vorschlag' && allowance.monthly !== undefined && allowance.annualEur !== undefined ? allowance : null
  if (recorded === null && suggestion === null) return null

  const refresh = () => queryClient.invalidateQueries({ queryKey: getWageTaxAllowanceControllerGetQueryKey(year) })
  const fail = (error: unknown) => {
    triggerSaveErrorHaptic()
    setFeedback({ kind: 'error', text: failureMessage(error, { conflict: tr('cockpit.freibetrag.keinFreibetrag'), unknown: tr('cockpit.freibetrag.fehler') }) })
  }
  async function markApplied() {
    setFeedback(null)
    try {
      await record.mutateAsync({ jahr: year })
    } catch (error) {
      return fail(error)
    }
    await refresh()
    setFeedback({ kind: 'ok', text: tr('cockpit.freibetrag.gespeichert') })
  }
  async function takeBack() {
    setFeedback(null)
    try {
      await remove.mutateAsync({ jahr: year })
    } catch (error) {
      return fail(error)
    }
    await refresh()
    setFeedback({ kind: 'ok', text: tr('cockpit.freibetrag.zurueckgenommen') })
  }

  const filing = recorded?.mandatoryFiling ?? suggestion?.mandatoryFiling
  const duty =
    filing === 'ja' ? tr('cockpit.freibetrag.pflicht') : filing === 'unklar' ? tr('cockpit.freibetrag.pflichtUnklar') : null
  const status =
    feedback === null ? null : (
      <Text style={feedback.kind === 'ok' ? s.ok : s.error} accessibilityLiveRegion="polite" {...(feedback.kind === 'error' ? { accessibilityRole: 'alert' as const } : {})} testID="freibetrag-status">
        {feedback.text}
      </Text>
    )

  if (recorded !== null) {
    return (
      <Card testID="freibetrag-hinweis">
        <View style={s.box}>
          <Text style={s.heading}>{tr('cockpit.freibetrag.titel', { jahr: recorded.taxYear })}</Text>
          <Text style={s.body} testID="freibetrag-erfasst">
            {tr('cockpit.freibetrag.erfasst', { datum: isoDateToGerman(recorded.appliedOn), bis: recorded.validThroughYear })}
          </Text>
          {duty ? <Text style={s.body} testID="freibetrag-pflicht">{duty}</Text> : null}
          {recorded.expiresAfterThisYear ? (
            <Text style={s.body} testID="freibetrag-auslauf">
              {tr('cockpit.freibetrag.auslauf', { jahr: recorded.validThroughYear, naechstes: recorded.validThroughYear + 1 })}
            </Text>
          ) : null}
          <Button variant="ghost" onPress={() => confirmForget.ask(() => void takeBack(), { jahr: recorded.taxYear })} disabled={remove.isPending} testID="freibetrag-zuruecknehmen">
            {tr('cockpit.freibetrag.zuruecknehmen')}
          </Button>
          {status}
        </View>
        {confirmForget.dialog}
      </Card>
    )
  }

  // `suggestion` is set here: the early return above covers the case without both.
  const offer = suggestion!
  const range = monthlyRange(offer.monthly!)
  const month = formatDateIn(i18n.language, new Date(Date.UTC(offer.taxYear, (offer.firstMonth ?? 1) - 1, 1)), { month: 'long', timeZone: 'UTC' })
  const amount = range.from === range.to ? formatEuro(range.from) : tr('cockpit.freibetrag.spanne', { von: formatEuro(range.from), bis: formatEuro(range.to) })
  const years = offer.validThroughYear !== undefined && offer.validThroughYear > offer.taxYear ? tr('cockpit.freibetrag.jahreZwei', { jahr: offer.taxYear, bis: offer.validThroughYear }) : tr('cockpit.freibetrag.jahrEins', { jahr: offer.taxYear })

  return (
    <Card testID="freibetrag-hinweis">
      <View style={s.box}>
        <Text style={s.heading}>{tr('cockpit.freibetrag.titel', { jahr: offer.taxYear })}</Text>
        <Text style={s.body} testID="freibetrag-wirkung">
          {tr('cockpit.freibetrag.wirkung', { monat: month, betrag: amount, folgejahr: offer.taxYear + 1 })}
        </Text>
        <Text style={s.body} testID="freibetrag-grundlage">
          {`${tr('cockpit.freibetrag.grundlage', { betrag: formatEuro(offer.annualEur!), jahr: offer.basisYear })} ${years}`}
        </Text>
        {duty ? <Text style={s.duty} testID="freibetrag-pflicht">{duty}</Text> : null}
        <Text style={s.body} testID="freibetrag-antrag">
          {tr('cockpit.freibetrag.antrag', { bis: isoDateToGerman(offer.window.to) })}
        </Text>
        <Button variant="ghost" onPress={() => void markApplied()} disabled={record.isPending} testID="freibetrag-beantragt">
          {tr('cockpit.freibetrag.beantragt')}
        </Button>
        {status}
      </View>
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const box: ViewStyle = { gap: t.space.s2 }
  const heading: TextStyle = { ...t.type.bodyStrong, color: t.color.tinte }
  const body: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  const duty: TextStyle = { ...t.type.small, color: t.color.tinte }
  const ok: TextStyle = { ...t.type.small, color: t.color.ok }
  const error: TextStyle = { ...t.type.small, color: t.color.fehler }
  return { box, heading, body, duty, ok, error }
}
