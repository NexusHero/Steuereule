import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, useTheme } from '@steuereule/ui'
import { getCockpitControllerGetCockpitSummaryQueryKey, getTaxEstimateControllerGetQueryKey, useLinkControllerGet } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { TaxYearLinkSection } from '../master-data/TaxYearLinkSection'
import { InlineLoadFailure } from '../shared/InlineLoadFailure'

/** A mention invites a local decision. The chat never writes a filing choice or resends a message. */
export function ChatHouseholdSetup({ taxYear, message }: { readonly taxYear: number; readonly message: string }) {
  const [view, setView] = useState<'offer' | 'open' | 'closed'>('offer')
  const theme = useTheme()
  const { t } = useTranslation(APP_NS)
  const client = useQueryClient()
  const mentioned = /\b(?:wir|verheiratet|meine? (?:ehe)?(?:frau|mann|partnerin|partner)|person b|zusammenveranlagung|gemeinsame erklärung)\b/i.test(message)
  const enabled = view === 'open' || (mentioned && view === 'offer')
  const link = useLinkControllerGet(taxYear, { query: { enabled, retry: false } })
  if (!enabled || link.isPending) return null
  if (link.isError) {
    return <InlineLoadFailure what={t('stammdaten.kopplungStand.loadError')} error={link.error} onRetry={() => void link.refetch()} />
  }
  const current = link.data.data
  const close = () => {
    setView('closed')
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
  if (current.filingType !== 'keine' || current.personBHasOwnAccount || current.personBConsentPending || current.consentRequestedFromMe) return null
  return (
    <View style={{ padding: theme.space.s3, gap: theme.space.s2 }}>
      <Text style={{ ...theme.type.body, color: theme.color.tinte }}>{t('advisor.chat.householdHint', { jahr: taxYear })}</Text>
      <Button onPress={() => setView('open')} testID="chat-haushalt-oeffnen">{t('advisor.chat.householdOpen')}</Button>
      <Button onPress={close} variant="ghost" testID="chat-haushalt-spaeter">{t('advisor.chat.householdLater')}</Button>
    </View>
  )
}
