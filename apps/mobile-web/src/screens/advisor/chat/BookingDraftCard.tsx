// A booking the owl or a receipt proposes (ADR-0101 §18): shown as a readable booking, applied or undone like any draft.
import { useQueryClient } from '@tanstack/react-query'
import { BookingReview } from './BookingReview'
import { OpenBusiness } from '../BusinessLink'
import { useContext, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button } from '@steuereule/ui'
import { businessOfInstance, findAccount, formatEuroCents, parseBookingDraft, toGermanDate, type AdvisorActionProposal, type ChartOfAccounts } from '@steuereule/core'
import { advisorControllerApplyBatch, invalidateTaxYear, useBusinessControllerProfile } from '@steuereule/api-client'
import { APP_NS } from '../../../i18n/resources'
import type { makeStyles } from '../AdvisorChatPanel.styles'
import { useOptionalCopilotBridge } from '../CopilotBridgeProvider'
import { advisorFailureText } from './advisorFailureText'

function currentDraft(source: AdvisorActionProposal, review: AdvisorActionProposal | null) {
  return source.status === 'pending' && review?.actionId === source.actionId ? review : source
}

export function BookingDraftCard({
  action: source,
  onReviewed,
  onApply,
  onUndo,
  onDismiss,
  styles,
  testIDPrefix = 'buchung-entwurf',
}: {
  readonly action: AdvisorActionProposal
  readonly onReviewed?: (action: AdvisorActionProposal) => void
  readonly onApply?: ((actionId: string) => Promise<void> | void) | undefined
  readonly onUndo?: ((actionId: string) => Promise<void> | void) | undefined
  readonly onDismiss?: ((actionId: string) => Promise<void> | void) | undefined
  readonly styles: ReturnType<typeof makeStyles>
  readonly testIDPrefix?: string | undefined
}) {
  const { t: tr } = useTranslation(APP_NS)
  const client = useQueryClient()
  const open = useContext(OpenBusiness)
  const [editing, setEditing] = useState(false)
  const [review, setReview] = useState<AdvisorActionProposal | null>(null)
  const action = currentDraft(source, review)
  const ref = businessOfInstance(action.instance ?? '')
  const [busy, setBusy] = useState(false)
  const [thrown, setThrown] = useState<string | null>(null)
  // Why the API refused to post it (a locked period, a broken chain ...): on the card of that draft, in its German words.
  const bridge = useOptionalCopilotBridge()
  const refused = bridge?.applyFailure?.actionId === action.actionId ? bridge.applyFailure.message : thrown
  const parsed = parseBookingDraft(action.newValue)
  const year = parsed.ok ? Number(parsed.draft.date.slice(0, 4)) : 0
  // The chart decides what an account number means: the label comes from the book's own chart.
  const profile = useBusinessControllerProfile(year, { person: ref.person, betrieb: ref.business }, { query: { enabled: parsed.ok, retry: false } })
  const chart: ChartOfAccounts | null = profile.data?.data.chart ?? null

  async function postReview(actionId: string) {
    const { data } = await advisorControllerApplyBatch(year, { drafts: [{ actionId, reviewedBooking: action.newValue }] })
    const applied = data.actions[0] as unknown as AdvisorActionProposal
    setReview(applied)
    onReviewed?.(applied)
    await invalidateTaxYear(client, year)
  }

  async function run(handler: ((actionId: string) => Promise<void> | void) | undefined) {
    if (!handler || busy) return
    setBusy(true)
    setThrown(null)
    try {
      await handler(action.actionId)
      if (handler === onUndo || handler === onDismiss) setReview(null)
    } catch (error) {
      // NR-06: never the raw `error.message` ("Failed to fetch") — the API's own words or the shared wording.
      setThrown(advisorFailureText(error, tr, { server: tr('advisor.chat.applyFailed'), unknown: tr('advisor.chat.applyFailed') }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.actionCard} testID="buchung-entwurf-karte">
      <View style={styles.actionHeader}>
        <Text style={styles.actionLabel}>{action.label}</Text>
      </View>

      <Text style={styles.diffValues}>{tr('bestaetigung.buchung.ziel', { who: tr('bestaetigung.buchung.person', { person: ref.person }), business: ref.business })}</Text>
      {parsed.ok ? (
        <View style={styles.diffBox}>
          <Text style={styles.diffValues} testID={`${testIDPrefix}-kopf`}>
            {`${toGermanDate(parsed.draft.date) ?? parsed.draft.date} · ${parsed.draft.text} · ${parsed.draft.documentNumber}`}
          </Text>
          {parsed.draft.lines.map((line, index) => {
            const label = chart === null ? null : findAccount(chart, line.account)?.label
            return (
              <Text key={`${line.account}-${index}`} style={styles.diffValues} testID={`${testIDPrefix}-zeile-${index}`}>
                {[
                  line.side === 'debit' ? tr('business.entwurf.soll') : tr('business.entwurf.haben'),
                  label ? `${line.account} ${label}` : line.account,
                  formatEuroCents(line.amount / 100),
                  line.taxKey && line.taxKey !== 'none' ? tr(`business.steuerschluessel.${line.taxKey}`) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            )
          })}
        </View>
      ) : (
        // The draft cannot be shown as a booking (e.g. a regular payment without its year): the reason, plainly.
        <Text style={styles.actionReason} accessibilityRole="alert" testID={`${testIDPrefix}-ungueltig`}>
          {parsed.reason}
        </Text>
      )}

      <Text style={styles.actionReason}>{action.reason}</Text>
      {refused !== null && action.status !== 'applied' ? (
        <Text style={styles.actionReason} accessibilityRole="alert" testID={`${testIDPrefix}-fehler`}>
          {refused}
        </Text>
      ) : null}

      {parsed.ok && action.status === 'pending' && onApply && action.field === 'entry' ? (
        editing ? <BookingReview draft={parsed.draft} onCancel={() => setEditing(false)} onReview={(newValue) => {
          setReview({ ...source, newValue })
          setEditing(false)
        }} /> : <Button variant="ghost" disabled={busy} onPress={() => setEditing(true)} testID="review-edit">{tr('business.entwurf.bearbeiten')}</Button>
      ) : null}
      {action.status === 'applied' && open ? <Button variant="ghost" onPress={() => open(year, ref)} testID="review-book">{tr('business.entwurf.buch', { year })}</Button> : null}
      <View style={styles.actionFooter}>
        {action.status === 'dismissed' ? (
          <Text style={styles.mutedStatusBadge}>{tr('advisor.chat.dismissedBadge')}</Text>
        ) : action.status === 'superseded' ? (
          <Text style={styles.mutedStatusBadge}>{tr(action.supersededBy?.length ? 'advisor.chat.alternativeBadge' : 'advisor.chat.supersededBadge')}</Text>
        ) : action.status === 'applied' ? (
          <View style={styles.appliedRow}>
            <Text style={styles.appliedBadge} testID={`${testIDPrefix}-gebucht`}>
              {tr('business.entwurf.gebucht')}
            </Text>
            {onUndo ? (
              <Pressable accessibilityRole="button" accessibilityLabel={tr('advisor.chat.undoAria')} disabled={busy} onPress={() => void run(onUndo)} style={styles.undoButton} testID={`${testIDPrefix}-rueckgaengig`}>
                <Text style={styles.undoButtonText}>{tr('business.entwurf.stornieren')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <Button disabled={busy || !parsed.ok || editing} onPress={() => void run(action === source ? onApply : postReview)} testID={`${testIDPrefix}-uebernehmen`}>
            {tr('business.entwurf.buchen')}
          </Button>
        )}
        {onDismiss && action.status === 'pending' ? (
          <Pressable accessibilityRole="button" accessibilityLabel={tr('advisor.chat.dismissAria')} disabled={busy} onPress={() => void run(onDismiss)} style={styles.inspectMaskBtn} testID={`${testIDPrefix}-verwerfen`}>
            <Text style={styles.inspectMaskText}>{tr('advisor.chat.dismissButton')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}
