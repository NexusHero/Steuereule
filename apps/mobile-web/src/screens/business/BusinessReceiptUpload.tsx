import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { declaresSelfEmployment, useSelfEmploymentCapability } from '../../config/useSelfEmployment'
import {
  advisorControllerApplyAction,
  getAdvisorControllerGetSessionQueryKey,
  type AdvisorSessionResponseDto,
  advisorControllerUndoAction,
  useInterviewControllerGetInterview,
} from '@steuereule/api-client'
import type { AdvisorActionProposal } from '@steuereule/core'
import { Choice } from './Choice'
import { APP_NS } from '../../i18n/resources'
import { captureReceipt } from '../../lib/receipts/captureReceipt'
import { uploadBusinessReceipt } from '../../lib/receipts/uploadBusinessReceipt'
import { BUSINESS_RECEIPT_ACCEPT, ReceiptPickerButton } from '../../documents/ReceiptPickerButton'
import { BookingDraftCard } from '../../chat/BookingDraftCard'
import { makeStyles } from '../../chat/AdvisorChatPanel.styles'
import { useRefreshBusiness } from './useBusiness'

type Direction = 'ausgabe' | 'einnahme'

function latestBooking(messages: AdvisorSessionResponseDto['messages'], id: string) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const meta = messages[i]?.meta
    const action = [meta?.action, ...(meta?.actions ?? [])].find(item => item?.actionId === id && item.screen === 'buchung')
    if (action) return action
  }
  return undefined
}

/**
 * A receipt of the business (ADR-0101 §6): the direction is chosen, the file goes through the one receipt pipeline
 * (ADR-0097), and what comes out is a booking draft shown as a booking, taken over or not by the user.
 * `onlyForSelfEmployed` hides it where the user has no self-employment (the Belege tab).
 */
export function BusinessReceiptUpload({ taxYear, person = 'A', business = 1, onlyForSelfEmployed = false }: { readonly taxYear: number; readonly person?: 'A' | 'B'; readonly business?: number; readonly onlyForSelfEmployed?: boolean }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const capability = useSelfEmploymentCapability()
  const interview = useInterviewControllerGetInterview(taxYear, undefined, { query: { enabled: onlyForSelfEmployed } })
  const refresh = useRefreshBusiness(taxYear)
  const [direction, setDirection] = useState<Direction>('ausgabe')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [draft, setDraft] = useState<AdvisorActionProposal | null>(null)

  const client = useQueryClient()
  const draftId = draft?.actionId

  // Tabs stay mounted. Follow this receipt across conversations without opening a new chat.
  useEffect(() => {
    if (!draftId) return
    const [sessionPath] = getAdvisorControllerGetSessionQueryKey(taxYear)
    return client.getQueryCache().subscribe(event => {
      if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryKey[0] !== sessionPath) return
      const session = client.getQueryData<{ data: AdvisorSessionResponseDto }>(event.query.queryKey)
      const messages = session?.data?.messages
      if (!messages) return
      const latest = latestBooking(messages, draftId)
      if (latest) setDraft(current => current?.actionId === draftId
        ? { ...current, status: latest.status, newValue: latest.newValue }
        : current)
    })
  }, [client, draftId, taxYear])

  if (onlyForSelfEmployed) {
    const answers = interview.data?.data.answers ?? {}
    if (!capability.enabled || !declaresSelfEmployment(answers)) return null
  }

  async function take(file: File) {
    setBusy(true)
    setMessage(null)
    setDraft(null)
    const result = await captureReceipt(file, { taxYear, kind: 'geschaeftsbeleg', direction, business, person, deps: { upload: uploadBusinessReceipt(direction) } })
    setBusy(false)
    if (!result.ok) return setMessage(tr('business.beleg.fehler'))
    const staged = result.response.stagedAction
    if (staged === undefined || staged === null) return setMessage(result.response.assistantMessage?.content ?? tr('business.beleg.keinEntwurf'))
    setDraft(staged as unknown as AdvisorActionProposal)
    // Staging publishes a message in the same year, even before the user posts the entry.
    refresh()
  }

  async function run(call: typeof advisorControllerApplyAction, status: 'applied' | 'pending', actionId: string) {
    // A refusal rejects with the ApiError itself: the card words it (the API's German domain reason, else the
    // shared wording, WEB-44).
    await call(taxYear, actionId)
    setDraft((d) => (d === null ? d : { ...d, status }))
    refresh()
  }

  return (
    <View testID="beleg-geschaeft">
      <Text style={{ ...t.type.itemTitle, color: t.color.tinte, marginBottom: t.space.s2 }}>{tr('business.beleg.titel')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2, marginBottom: t.space.s3 }}>
        {(['ausgabe', 'einnahme'] as const).map((d) => (
          <Choice key={d} selected={direction === d} onPress={() => setDirection(d)} testID={`beleg-richtung-${d}`}>
            {tr(`business.beleg.richtung.${d}`)}
          </Choice>
        ))}
      </View>
      <ReceiptPickerButton accept={BUSINESS_RECEIPT_ACCEPT} onFile={(file) => void take(file)} disabled={busy} testID="beleg-geschaeft-datei" unsupportedHint={tr('business.bank.nurWeb')}>
        {busy ? tr('business.beleg.liest') : tr('business.beleg.hochladen')}
      </ReceiptPickerButton>
      {message !== null ? (
        <Text style={{ ...t.type.small, color: t.color.tinte2, marginTop: t.space.s2 }} testID="beleg-geschaeft-hinweis">
          {message}
        </Text>
      ) : null}
      {draft !== null ? (
        <BookingDraftCard
          key={draft.actionId + ':' + draft.status}
          action={draft}
          onReviewed={(applied) => { setDraft(applied); refresh() }}
          styles={styles}
          onApply={(id) => run(advisorControllerApplyAction, 'applied', id)}
          onUndo={(id) => run(advisorControllerUndoAction, 'pending', id)}
        />
      ) : null}
    </View>
  )
}

