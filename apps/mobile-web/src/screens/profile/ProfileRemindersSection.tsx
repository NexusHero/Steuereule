import { useState } from 'react'
import { ActivityIndicator, Switch, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, useTheme, type UiTheme } from '@steuereule/ui'
import {
  getRemindersControllerGetSettingsQueryKey,
  useRemindersControllerGetSettings,
  useRemindersControllerSetReminder,
  useWebPushSubscriptionsControllerPublicKey,
  type ReminderSettingDto,
} from '@steuereule/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { APP_NS } from '../../i18n/resources'
import { useAccountSession } from '../../auth/useAccountSession'
import { useApiFailureMessage } from '../../net/apiFailure'
import { isNativeApp } from '../../lib/native/platform'
import { pushManager } from '../../lib/native/pushManager'
import { browserSupportsWebPush, webPushManager } from '../../lib/webPush/webPush'
import { switchColors } from '../shared/switchColors'

type ReminderKind = ReminderSettingDto['kind']
type ReminderChannel = ReminderSettingDto['channel']

/** The order and the copy of each kind (ADR-0118 §1). */
const KINDS: readonly { kind: ReminderKind; title: string; description: string }[] = [
  { kind: 'objection-deadline', title: 'profil.erinnerungen.einspruchTitel', description: 'profil.erinnerungen.einspruchBeschreibung' },
  { kind: 'filing-deadline', title: 'profil.erinnerungen.abgabeTitel', description: 'profil.erinnerungen.abgabeBeschreibung' },
  { kind: 'prepayment-due', title: 'profil.erinnerungen.vorauszahlungTitel', description: 'profil.erinnerungen.vorauszahlungBeschreibung' },
  { kind: 'wage-tax-allowance-expiry', title: 'profil.erinnerungen.freibetragTitel', description: 'profil.erinnerungen.freibetragBeschreibung' },
  { kind: 'wage-tax-certificate', title: 'profil.erinnerungen.bescheinigungTitel', description: 'profil.erinnerungen.bescheinigungBeschreibung' },
]

/** Why a channel could not be switched on: the person refused the permission, or the device cannot do it. */
type ChannelProblem = { readonly channel: ReminderChannel; readonly reason: 'denied' | 'unsupported' }

/**
 * ADR-0118 §4 and its amendment of 2026-12-04: reminders switched per kind and channel (e-mail; push in the app;
 * web push in the browser). Off until switched on; the switch shows what the API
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
  const [problem, setProblem] = useState<ChannelProblem | null>(null)
  // Push in the app; web push in a browser that can do it, and only where the server has a VAPID key (ADR-0118).
  const native = isNativeApp()
  const webPushKey = useWebPushSubscriptionsControllerPublicKey({ query: { enabled: !native, staleTime: Infinity, retry: false } })
  const webPublicKey = !native && browserSupportsWebPush() ? (webPushKey.data?.data.publicKey ?? null) : null
  const channels: readonly ReminderChannel[] = ['email', ...(native ? (['push'] as const) : []), ...(webPublicKey !== null ? (['web-push'] as const) : [])]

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

  const enabledOf = (kind: ReminderKind, channel: ReminderChannel) =>
    query.data.data.settings.some((row) => row.kind === kind && row.channel === channel && row.enabled)

  /** Switching a channel on first gets this device or browser ready (permission, token, subscription); then the consent is recorded. */
  async function change(kind: ReminderKind, channel: ReminderChannel, enabled: boolean) {
    setError(null)
    setProblem(null)
    if (enabled && channel === 'push') {
      const registered = await pushManager.register({ prompt: true })
      if (registered !== 'registered') return setProblem({ channel, reason: registered === 'denied' ? 'denied' : 'unsupported' })
    }
    if (enabled && channel === 'web-push' && webPublicKey !== null) {
      const subscribed = await webPushManager.subscribe(webPublicKey)
      if (subscribed !== 'subscribed') return setProblem({ channel, reason: subscribed })
    }
    record(kind, channel, enabled)
  }

  function record(kind: ReminderKind, channel: ReminderChannel, enabled: boolean) {
    mutation.mutate(
      { kind, channel, data: { enabled } },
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
          <View style={styles.channels}>
            {channels.map((channel) => (
              <View key={channel} style={styles.channelRow}>
                <Text style={styles.channelLabel}>{tr(`profil.erinnerungen.kanal.${channel}`)}</Text>
                <Switch
                  testID={channel === 'email' ? `profil-erinnerung-${kind}` : `profil-erinnerung-${kind}-${channel}`}
                  accessibilityLabel={channel === 'email' ? tr(title) : `${tr(title)}: ${tr(`profil.erinnerungen.kanal.${channel}`)}`}
                  value={enabledOf(kind, channel)}
                  disabled={!verified || mutation.isPending}
                  onValueChange={(next) => void change(kind, channel, next)}
                  trackColor={switchColors(t).trackColor}
                  thumbColor={t.color.karte}
                />
              </View>
            ))}
          </View>
        </View>
      ))}
      {problem === null ? null : (
        <Text style={styles.error} testID={`profil-erinnerungen-${problem.channel}-${problem.reason}`} accessibilityRole="alert">
          {tr(`profil.erinnerungen.kanalProblem.${problem.channel}.${problem.reason}`)}
        </Text>
      )}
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
    channels: { gap: t.space.s2, alignItems: 'flex-end' } as ViewStyle,
    channelRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.s2 } as ViewStyle,
    channelLabel: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    title: { ...t.type.cardTitle, color: t.color.tinte } as TextStyle,
    label: { ...t.type.labelStrong, color: t.color.tinte } as TextStyle,
    description: { ...t.type.small, color: t.color.tinte2 } as TextStyle,
    error: { ...t.type.small, color: t.color.fehler } as TextStyle,
  }
}
