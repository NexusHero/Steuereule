import { OwlMark } from '../../marks/OwlMark'
import { useEffect, useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Card, useBreakpoint, useTheme } from '@steuereule/ui'
import { getAccountSecondFactorControllerStatusQueryKey, useAccountSecondFactorControllerStatus } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useAuthClient } from '../../auth/AuthClientProvider'
import { useAccountSession } from '../../auth/useAccountSession'
import { LoadingState } from '../shared/ScreenState'
import { TotpEnrollment } from './TotpEnrollment'
import { makeSecurityStyles } from './styles'
import { webPushManager } from '../../lib/webPush/webPush'

/**
 * ADR-0117: a second factor is mandatory for an account that signs in with a password. The API refuses such an
 * account without one on every data route (`SECOND_FACTOR_SETUP_REQUIRED`); this gate is what the person sees
 * instead of a screen full of refused requests: the setup, and the app again once the factor is on.
 *
 * Only a signed-in account is asked. When the status cannot be read the app is shown: the server decides and
 * refuses what it must, so a failed read here never opens anything and never locks anyone out.
 */
export function SecondFactorGate({ children }: { readonly children: ReactNode }) {
  const { state, retry: retrySession } = useAccountSession()
  const queryClient = useQueryClient()
  // The session says whether the factor is on: only an account that shows it off is asked what the server requires of
  // it (a provider-only account is not asked). An account with the factor, or a session that says nothing, goes on.
  const factorOff = state.status === 'signed-in' && (state.session.user as { twoFactorEnabled?: unknown }).twoFactorEnabled === false
  const status = useAccountSecondFactorControllerStatus({ query: { enabled: factorOff, retry: false } })
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)

  // Mount the nested navigator only after the initial session and required status have resolved.
  // Mounting it first and then replacing it with the loader discards the initial deep link.
  // A retry after a failed session read belongs to the mounted screen. Replacing it
  // with the initial loader would reset the nested stack to the cockpit.
  const [initialRead, setInitialRead] = useState(true)
  useEffect(() => {
    if (state.status !== 'loading') setInitialRead(false)
  }, [state.status])
  if (initialRead && state.status === 'loading') return <LoadingState bp={bp} label={tr('device.sessionChecking')} />
  if (factorOff && status.isPending) return <LoadingState bp={bp} label={tr('sicherheit.loading')} />
  if (!factorOff) return <>{children}</>
  const missing = status.data?.data.required === true && status.data.data.enabled === false
  if (!missing) return <>{children}</>
  return (
    <SecondFactorSetup
      onEnabled={() => {
        void retrySession()
        void queryClient.invalidateQueries({ queryKey: getAccountSecondFactorControllerStatusQueryKey() })
      }}
    />
  )
}

function SecondFactorSetup({ onEnabled }: { readonly onEnabled: () => void }) {
  const t = useTheme()
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const authClient = useAuthClient()
  const queryClient = useQueryClient()
  const styles = makeSecurityStyles(t)
  const [signOutFailed, setSignOutFailed] = useState(false)

  async function signOut() {
    setSignOutFailed(false)
    try {
      // The browser's push subscription ends with the session, while the session can still authorise it.
      await webPushManager.unsubscribe()
      const { error } = await authClient.signOut()
      if (error) throw new Error('sign-out refused')
      // The gate asks the session again; signed out, it shows its children (the app's own sign-in redirect).
      queryClient.clear()
    } catch {
      setSignOutFailed(true)
    }
  }

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="zweifaktor-pflicht">
      <Card style={styles.card}>
        <OwlMark variant="tinte" size={36} />
        <Text style={styles.sectionTitle} role="heading" aria-level={1}>
          {tr('sicherheit.zweiterFaktorPflicht.title')}
        </Text>
        <Text style={styles.sectionBody}>{tr('sicherheit.zweiterFaktorPflicht.body')}</Text>
      </Card>
      <TotpEnrollment onEnabled={onEnabled} />
      <View>
        <Button variant="ghost" onPress={() => void signOut()} testID="zweifaktor-pflicht-abmelden">
          {tr('sicherheit.zweiterFaktorPflicht.signOut')}
        </Button>
        {signOutFailed ? (
          <Text style={styles.sectionBody} accessibilityRole="alert">
            {tr('profil.signOut.failed')}
          </Text>
        ) : null}
      </View>
    </ScrollView>
  )
}
