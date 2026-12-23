import * as RN from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { useLinkTo } from '@react-navigation/native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { useAccountSession } from '../../auth/useAccountSession'
import { useActiveTimeCounter } from '../../lib/activeTime/useActiveTimeCounter'
import { isWorkTab } from '../../lib/activeTime/workTabs'
import { rememberReturnTo } from '../../routing/sessionMemory'
import { CopilotBridgeProvider } from '../../screens/advisor/CopilotBridgeProvider'
import { GuestNotice, UnverifiedAccountBanner } from '../../screens/shared/UnverifiedAccountBanner'
import { AppTabs } from '../AppTabs'
import { ShellStateProvider, useShellState } from '../../routing/ShellState'
import { useSubmissionGate } from '../../routing/SubmissionGateContext'
import type { RootStackParamList } from '../../routing/routes'
import { useShellRedirects } from './useShellRedirects'

export function AppRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'App'>) {
  const { resetSubmissionGate } = useSubmissionGate()
  const queryClient = useQueryClient()
  return (
    <ShellStateProvider
      startInInterview={route.params?.start === 'interview'}
      onRegister={() => navigation.replace('Registration')}
      onLogin={() => navigation.replace('Login')}
      onOpenPrintout={(year) => navigation.navigate('App', { screen: 'Cockpit', params: { screen: 'Printout', params: { year: String(year) } } })}
      onOpenConfirmation={(year) => navigation.navigate('App', { screen: 'Cockpit', params: { screen: 'Confirmation', params: { year: String(year) } } })}
      onSignedOut={() => {
        resetSubmissionGate()
        queryClient.clear()
        navigation.replace('Login')
        rememberReturnTo(null)
      }}
    >
      <TabbedShell />
    </ShellStateProvider>
  )
}

function TabbedShell() {
  useShellRedirects()
  const { state: sessionState } = useAccountSession()
  const linkTo = useLinkTo()
  const { taxYear, setTaxYear, focusedTab, switchToTab, onLogin } = useShellState()
  // ADR-0126 §6: the active minutes per tax year, for „Ersparnis pro Stunde“ in the Verlauf. Only work on the
  // return counts: reading the Verlauf or changing the profile saves no tax.
  const { onActivity } = useActiveTimeCounter(taxYear, sessionState.status === 'signed-in' && isWorkTab(focusedTab))

  return (
    <CopilotBridgeProvider
      mode={focusedTab === 'Owl' ? 'eulen-modus' : 'cockpit'}
      onModeChange={(next) => switchToTab(next === 'eulen-modus' ? 'Owl' : 'Cockpit')}
      taxYear={taxYear}
      onSwitchYear={setTaxYear}
      isAuthenticated={sessionState.status === 'signed-in'}
    >
      <RN.View style={{ flex: 1 }} onTouchStartCapture={RN.Platform.OS === 'web' ? undefined : onActivity}>
        {/* API-16 (ADR-0030): a never-verified account is told on every screen when it will be deleted. */}
        <UnverifiedAccountBanner onOpenExport={() => linkTo('/app/profil/datenschutz')} />
        <AppTabs guestNotice={sessionState.status === 'signed-out' ? <GuestNotice onLogin={onLogin} /> : null} />
      </RN.View>
    </CopilotBridgeProvider>
  )
}
