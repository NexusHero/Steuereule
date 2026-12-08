import { useState } from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, useTheme } from '@steuereule/ui'
import { getActiveTimeControllerStateQueryKey, getYearHistoryControllerGetQueryKey, useActiveTimeControllerDeleteAll, useActiveTimeControllerSetTracking, useActiveTimeControllerState } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { makePrivacyStyles } from './styles'
import { useApiFailureMessage } from '../../net/apiFailure'
import { durationText } from '../../lib/activeTime/duration'
import { useConfirmAction } from '../../confirm/useConfirmAction'

/**
 * Datenschutz section: the measured time in the app (ADR-0126 §6). It shows whether the time is counted (not
 * before the user answered the notice), the minutes per tax year, the switch, and deletes what was measured.
 */
export function ActiveTimeSection() {
  const { t: tr } = useTranslation(APP_NS)
  const styles = makePrivacyStyles(useTheme())
  const queryClient = useQueryClient()
  const state = useActiveTimeControllerState()
  const setTracking = useActiveTimeControllerSetTracking()
  const deleteAll = useActiveTimeControllerDeleteAll()
  const [error, setError] = useState<unknown>(null)
  const failureMessage = useApiFailureMessage()
  const confirmDelete = useConfirmAction('activeTimeDelete')

  async function run(action: () => Promise<unknown>) {
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(e)
    }
    // Either way the section and the Verlauf's „pro Stunde“ show what the server holds now.
    await queryClient.invalidateQueries({ queryKey: getActiveTimeControllerStateQueryKey() })
    await queryClient.invalidateQueries({ queryKey: getYearHistoryControllerGetQueryKey() })
  }

  if (state.isError) {
    return (
      <Card>
        <Text style={styles.sectionTitle}>{tr('aktiveZeit.titel')}</Text>
        <Text style={styles.hint} accessibilityRole="alert" testID="aktive-zeit-ladefehler">
          {failureMessage(state.error)}
        </Text>
        <Button variant="ghost" onPress={() => void state.refetch()} testID="aktive-zeit-erneut">
          {tr('apiFehler.retry')}
        </Button>
      </Card>
    )
  }

  const loaded = state.data?.data ?? null
  const tracking = loaded?.tracking === true
  const years = [...(loaded?.years ?? [])].sort((a, b) => b.year - a.year)
  // Before the user has answered the notice nothing is counted; the section says so and offers to start.
  const stateText = loaded === null ? tr('aktiveZeit.laden') : !loaded.informed ? tr('aktiveZeit.offen') : tracking ? tr('aktiveZeit.an') : tr('aktiveZeit.aus')
  const busy = setTracking.isPending || deleteAll.isPending

  return (
    <Card testID="aktive-zeit">
      <Text style={styles.sectionTitle}>{tr('aktiveZeit.titel')}</Text>
      <Text style={styles.sectionBody}>{tr('aktiveZeit.text')}</Text>
      <Text style={styles.sectionTitle} testID="aktive-zeit-stand">
        {stateText}
      </Text>
      {years.map((y) => (
        <Text key={y.year} style={styles.sectionBody} testID={`aktive-zeit-${y.year}`}>
          {tr('aktiveZeit.jahr', { jahr: y.year, dauer: durationText(y.minutes, tr) })}
        </Text>
      ))}
      {error !== null ? (
        <Text style={styles.hint} accessibilityRole="alert">
          {failureMessage(error, { server: tr('aktiveZeit.fehler'), unknown: tr('aktiveZeit.fehler') })}
        </Text>
      ) : null}
      {loaded !== null ? (
        <>
          <Button variant="ghost" onPress={() => void run(() => setTracking.mutateAsync({ data: { tracking: !tracking } }))} disabled={busy} testID="aktive-zeit-umschalten">
            {tracking ? tr('aktiveZeit.ausschalten') : loaded.informed ? tr('aktiveZeit.einschalten') : tr('aktiveZeit.hinweis.zaehlen')}
          </Button>
          {years.length > 0 ? (
            <Button variant="ghost" onPress={() => confirmDelete.ask(() => void run(() => deleteAll.mutateAsync()))} disabled={busy} testID="aktive-zeit-loeschen">
              {tr('aktiveZeit.loeschen')}
            </Button>
          ) : null}
        </>
      ) : null}
      {confirmDelete.dialog}
    </Card>
  )
}
