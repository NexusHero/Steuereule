import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, useTheme } from '@steuereule/ui'
import { getCockpitControllerGetCockpitSummaryQueryKey, getTaxEstimateControllerGetQueryKey, useLinkControllerGet } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { TaxYearLinkSection } from '../../household/TaxYearLinkSection'
import { InlineLoadFailure } from '../../forms/InlineLoadFailure'

/** A household signal invites a local decision. The chat never writes a filing choice or resends a message. */
export function ChatHouseholdSetup({ taxYear, onReturn }: { readonly taxYear: number; readonly onReturn?: (showReminder: boolean) => void }) {
  const [view, setView] = useState<'offer' | 'open' | 'closed'>('offer')
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const client = useQueryClient()
  const enabled = view !== 'closed'
  const link = useLinkControllerGet(taxYear, { query: { enabled, retry: false } })
  const current = link.data?.data
  const decided = !!current && (current.filingType !== 'keine' || current.personBHasOwnAccount || current.personBConsentPending || current.consentRequestedFromMe)
  useEffect(() => {
    if (view === 'offer' && decided) onReturn?.(false)
  }, [decided, view, onReturn])
  if (!enabled) return null
  if (link.isPending) return onReturn ? <Text style={{ color: theme.color.tinte }}>{t('strom.laden')}</Text> : null
  if (link.isError) {
    return <View>
      <InlineLoadFailure what={t('stammdaten.kopplungStand.loadError')} error={link.error} onRetry={() => void link.refetch()} />
      {onReturn ? <Button onPress={() => onReturn(true)} variant="ghost" testID="chat-haushalt-spaeter">{t('advisor.chat.householdSingle')}</Button> : null}
    </View>
  }
  const close = () => {
    setView('closed')
    onReturn?.(true)
    if (view === 'open') {
      void client.invalidateQueries({ queryKey: getCockpitControllerGetCockpitSummaryQueryKey(taxYear) })
      void client.invalidateQueries({ queryKey: getTaxEstimateControllerGetQueryKey(taxYear) })
    }
  }
  if (view === 'open') {
    return (
      <View>
        <TaxYearLinkSection taxYear={taxYear} />
        <Button onPress={close} testID="chat-haushalt-zurueck">{t('advisor.chat.householdBack')}</Button>
      </View>
    )
  }
  if (decided) return null
  return (
    <View style={{ padding: theme.space.s3, gap: theme.space.s2 }}>
      <Text style={{ ...theme.type.body, color: theme.color.tinte }}>{t(onReturn ? 'advisor.chat.householdFirst' : 'advisor.chat.householdHint', { jahr: taxYear })}</Text>
      <Button onPress={() => setView('open')} testID="chat-haushalt-oeffnen">{t('advisor.chat.householdOpen')}</Button>
      <Button onPress={close} variant="ghost" testID="chat-haushalt-spaeter">{t(onReturn ? 'advisor.chat.householdSingle' : 'advisor.chat.householdLater')}</Button>
    </View>
  )
}
