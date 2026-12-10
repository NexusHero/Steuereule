import { useState } from 'react'
import { Switch, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type UiTheme } from '@steuereule/ui'
import { getRemindersControllerGetSettingsQueryKey, useRemindersControllerGetSettings, useRemindersControllerSetReminder } from '@steuereule/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { APP_NS } from '../../i18n/resources'
import { useApiFailureMessage } from '../../net/apiFailure'
import { switchColors } from '../shared/switchColors'

const KIND = 'new-tax-office-reports' as const

/**
 * ADR-0121 rule 11: the e-mail when the weekly retrieval found new or corrected reports. A reminder kind of its own
 * (ADR-0118): off until switched on, the switch shows what the API recorded, and the mail names only the years.
 * While the settings cannot be read the switch is not shown: it never claims "off" for a notice that may be on.
 */
export function PrefillNoticeSwitch({ verified }: { readonly verified: boolean }) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const query = useRemindersControllerGetSettings()
  const mutation = useRemindersControllerSetReminder()
  const failureMessage = useApiFailureMessage()
  const [error, setError] = useState<string | null>(null)
  if (!query.isSuccess) return null
  const enabled = query.data.data.settings.some((row) => row.kind === KIND && row.channel === 'email' && row.enabled)

  const change = (next: boolean) => {
    setError(null)
    mutation.mutate(
      { kind: KIND, channel: 'email', data: { enabled: next } },
      {
        onSuccess: (response) => queryClient.setQueryData(getRemindersControllerGetSettingsQueryKey(), response),
        onError: async (failure) => {
          setError(failureMessage(failure, { server: tr('profil.erinnerungen.speicherfehler'), unknown: tr('profil.erinnerungen.speicherfehler') }))
          await queryClient.invalidateQueries({ queryKey: getRemindersControllerGetSettingsQueryKey() })
        },
      },
    )
  }

  return (
    <View style={styles.block}>
      <View style={styles.row}>
        <View style={styles.labelCol}>
          <Text style={styles.label}>{tr('profil.belegabruf.benachrichtigungTitel')}</Text>
          <Text style={styles.description}>{tr('profil.belegabruf.benachrichtigungBeschreibung')}</Text>
        </View>
        <Switch
          testID="profil-belegabruf-benachrichtigung"
          accessibilityLabel={tr('profil.belegabruf.benachrichtigungTitel')}
          value={enabled}
          disabled={!verified || mutation.isPending}
          onValueChange={change}
          trackColor={switchColors(t).trackColor}
          thumbColor={t.color.karte}
        />
      </View>
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert" testID="profil-belegabruf-benachrichtigung-fehler">
          {error}
        </Text>
      )}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  return {
    block: { gap: t.space.s2 } as ViewStyle,
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s3 } as ViewStyle,
    labelCol: { flex: 1, gap: t.space.s1 } as ViewStyle,
    label: { ...t.type.labelStrong, color: t.color.tinte } as TextStyle,
    description: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    error: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
