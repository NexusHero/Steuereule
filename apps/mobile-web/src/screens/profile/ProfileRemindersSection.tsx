import { useState } from 'react'
import { ActivityIndicator, Switch, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, useTheme, type UiTheme } from '@steuereule/ui'
import {
  getRemindersControllerGetSettingsQueryKey,
  useRemindersControllerGetSettings,
  useRemindersControllerSetReminder,
  type ReminderSettingDto,
} from '@steuereule/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { APP_NS } from '../../i18n/resources'
import { useAccountSession } from '../../auth/useAccountSession'
import { useApiFailureMessage } from '../../net/apiFailure'

type ReminderKind = ReminderSettingDto['kind']

/** The order and the copy of each kind (ADR-0118 §1). */
const KINDS: readonly { kind: ReminderKind; title: string; description: string }[] = [
  { kind: 'objection-deadline', title: 'profil.erinnerungen.einspruchTitel', description: 'profil.erinnerungen.einspruchBeschreibung' },
  { kind: 'filing-deadline', title: 'profil.erinnerungen.abgabeTitel', description: 'profil.erinnerungen.abgabeBeschreibung' },
]

/**
 * ADR-0118 §4: deadline reminders by e-mail, switched per kind. Off until switched on; the switch shows what the API
 * recorded, never an optimistic guess, and a reminder cannot be switched on for an address that is not confirmed.
 */
export function ProfileRemindersSection() {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const queryClient = useQueryClient()
  const { state } = useAccountSession()
  const verified = state.status === 'signed-in' && state.session.user.emailVerified === true
  // While the session is still loading the switches wait, without claiming the address is unconfirmed.
  const unverified = state.status === 'signed-in' && !verified
  const query = useRemindersControllerGetSettings()
  const mutation = useRemindersControllerSetReminder()
  const failureMessage = useApiFailureMessage()
  const [error, setError] = useState<string | null>(null)

  if (query.isPending) {
    return (
      <Card style={styles.card} testID="profil-erinnerungen">
        <Text style={styles.title}>{tr('profil.erinnerungen.titel')}</Text>
        <ActivityIndicator size="small" color={t.color.tinte} accessibilityLabel={tr('profil.erinnerungen.laden')} />
      </Card>
    )
  }

  // A failed read is never "alles aus": a reminder may well be on.
  if (query.isError) {
    return (
      <Card style={styles.card} testID="profil-erinnerungen">
        <Text style={styles.title}>{tr('profil.erinnerungen.titel')}</Text>
        <Text style={styles.error} testID="profil-erinnerungen-ladefehler" accessibilityRole="alert">
          {tr('profil.erinnerungen.ladefehler')}
        </Text>
      </Card>
    )
  }

  const enabledOf = (kind: ReminderKind) => query.data.data.settings.some((row) => row.kind === kind && row.channel === 'email' && row.enabled)

  function change(kind: ReminderKind, enabled: boolean) {
    setError(null)
    mutation.mutate(
      { kind, channel: 'email', data: { enabled } },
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
    <Card style={styles.card} testID="profil-erinnerungen">
      <Text style={styles.title}>{tr('profil.erinnerungen.titel')}</Text>
      <Text style={styles.description}>{tr('profil.erinnerungen.beschreibung')}</Text>
      {unverified ? (
        <Text style={styles.description} testID="profil-erinnerungen-unbestaetigt">
          {tr('profil.erinnerungen.unbestaetigt')}
        </Text>
      ) : null}
      {KINDS.map(({ kind, title, description }) => (
        <View key={kind} style={styles.row}>
          <View style={styles.labelCol}>
            <Text style={styles.label}>{tr(title)}</Text>
            <Text style={styles.description}>{tr(description)}</Text>
          </View>
          <Switch
            testID={`profil-erinnerung-${kind}`}
            accessibilityLabel={tr(title)}
            value={enabledOf(kind)}
            disabled={!verified || mutation.isPending}
            onValueChange={(next) => change(kind, next)}
            trackColor={{ false: t.color.linieWeich, true: t.color.funke }}
            thumbColor={t.color.karte}
          />
        </View>
      ))}
      {error === null ? null : (
        <Text style={styles.error} testID="profil-erinnerungen-fehler" accessibilityRole="alert">
          {error}
        </Text>
      )}
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  return {
    card: { marginTop: t.space.s4, padding: t.space.s4, gap: t.space.s3 } as ViewStyle,
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s3 } as ViewStyle,
    labelCol: { flex: 1, gap: t.space.s1 } as ViewStyle,
    title: { ...t.type.cardTitle, color: t.color.tinte } as TextStyle,
    label: { ...t.type.labelStrong, color: t.color.tinte } as TextStyle,
    description: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    error: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
