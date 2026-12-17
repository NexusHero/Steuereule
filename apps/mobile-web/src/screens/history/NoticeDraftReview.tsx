import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { advisorControllerApplyBatch, invalidateTaxYear } from '@steuereule/api-client'
import { formatDraftValue } from '@steuereule/core'
import { Button, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import type { ReceiptReadEntry } from '../../lib/receipts/useReceiptReader'
import { useApiFailureMessage } from '../../net/apiFailure'

interface Props {
  readonly entry: ReceiptReadEntry
  readonly receiptId: string | null
  readonly openYear: number
  readonly onOpenDrafts: (year: number) => void
  readonly onReviewed?: ((year: number) => void) | undefined
  readonly onSaving: (saving: boolean) => void
  readonly testID: string
}

/** A notice can be for a year outside the active interview. Never select the whole conversation. */
function noticeDrafts(entry: ReceiptReadEntry, id: string | null, year: number) {
  const notice = entry.response?.assessmentNotice
  const meta = entry.response?.assistantMessage?.meta
  if (!id || !notice || notice.receiptId !== id || notice.taxYearOnDocument !== year || !meta) return []
  const ids = new Set(notice.stagedActionIds)
  const actions = [ ...(meta.action ? [meta.action] : []), ...(meta.actions ?? []) ]
    .filter(a => a.receiptId === id && a.screen === 'assessment' && a.status === 'pending' && ids.has(a.actionId) && !a.alternativeGroup)
  if (actions.length !== ids.size || new Set(actions.map(a => a.actionId)).size !== ids.size) return []
  return actions
}

export function NoticeDraftReview({ entry, receiptId, openYear, onOpenDrafts, onReviewed, onSaving, testID }: Props) {
  const query = useQueryClient()
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const failureMessage = useApiFailureMessage()
  const [state, setState] = useState<'closed' | 'open' | 'saving' | 'saved'>('closed')
  const [error, setError] = useState<string | null>(null)
  const year = entry.outcome?.draftsTaxYear ?? openYear
  const actions = noticeDrafts(entry, receiptId, year)
  const fallback = () => onOpenDrafts(year)
  if (state === 'saved') return <>
    {error ? <Text accessibilityRole="alert" style={{ color: t.color.tinte }}>{error}</Text> : null}
    <Button onPress={() => onReviewed?.(year)}>{tr('verlauf.upload.zumJahr', { jahr: year })}</Button>
  </>
  if (state === 'closed') return (
    <Button variant="ghost" onPress={actions.length && onReviewed ? () => setState('open') : fallback} testID={testID + '-vorschlaege'}>
      {tr('verlauf.upload.zurEule')}
    </Button>
  )

  async function apply() {
    if (state !== 'open' || actions.length === 0) return
    onSaving(true)
    setState('saving')
    setError(null)
    try {
      await advisorControllerApplyBatch(year, { drafts: actions.map(({ actionId }) => ({ actionId })) })
    } catch (reason) {
      setError(failureMessage(reason))
      setState('open')
      onSaving(false)
      return
    }
    try {
      await invalidateTaxYear(query, year)
    } catch (reason) {
      setError(failureMessage(reason))
    } finally {
      // The write succeeded. Don't offer the same batch again if a refetch fails.
      setState('saved')
      onSaving(false)
      onReviewed?.(year)
    }
  }

  return <View style={{ gap: t.space.s2 }}>
    <Text style={{ color: t.color.tinte }}>{entry.response?.assistantMessage?.content}</Text>
    {actions.map(a => <Text key={a.actionId} style={{ color: t.color.tinte }} testID={testID + '-position-' + a.field}>
      {a.label} · {a.previousValue != null ? formatDraftValue(a.screen, a.field, a.previousValue) + ' → ' : ''}{formatDraftValue(a.screen, a.field, a.newValue)}
    </Text>)}
    {error ? <Text accessibilityRole="alert" style={{ color: t.color.tinte }}>{error}</Text> : null}
    <Button disabled={state === 'saving'} onPress={() => void apply()} testID={testID + '-uebernehmen'}>
      {tr('verlauf.upload.bestaetigen', { anzahl: actions.length, jahr: year })}
    </Button>
    <Button disabled={state === 'saving'} variant="ghost" onPress={fallback}>{tr('verlauf.upload.einzeln')}</Button>
  </View>
}
