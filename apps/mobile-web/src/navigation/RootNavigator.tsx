import { useEffect } from 'react'
import * as RN from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { DarkTheme, DefaultTheme, NavigationContainer, createNavigationContainerRef } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../i18n/resources'
import { leaveWithoutGuards } from '../screens/shared/leaveGuard'
import type { RootStackParamList } from './routes'
import { formatDocumentTitle, linking } from './linking'
import { useSubmissionGate } from './SubmissionGateContext'
import { leaveOnSessionExpiry } from './sessionExpiryExit'
import { guardedRoute } from './guardedRoute'
import { withSecondFactorGate } from './withSecondFactorGate'
import { AppRoute } from './routes/AppRoute'
import { ConfirmationRoute } from './routes/ConfirmationRoute'
import { PrintoutRoute } from './routes/PrintoutRoute'
import {
  DeviceRoute,
  LegalRoute,
  LoginRoute,
  OauthConsentRoute,
  OnboardingRoute,
  PasswordResetRoute,
  ReminderUnsubscribeRoute,
  RegistrationRoute,
  SplashRoute,
} from './routes/entryRoutes'

const RootStack = createNativeStackNavigator<RootStackParamList>()

// The screens that read or change an account's data (ADR-0117): an account without its second factor sets it up there.
const GatedAppRoute = withSecondFactorGate(AppRoute)
const GatedPrintoutRoute = withSecondFactorGate(PrintoutRoute)
const GatedConfirmationRoute = withSecondFactorGate(ConfirmationRoute)
const GatedDeviceRoute = withSecondFactorGate(DeviceRoute)
const GatedOauthConsentRoute = withSecondFactorGate(OauthConsentRoute)
const rootNavigation = createNavigationContainerRef<RootStackParamList>()

/** WEB-24: an expired session opens the sign-in, remembers the place and drops the signed-in state. */
function useSessionExpiryRedirect(): void {
  const { resetSubmissionGate } = useSubmissionGate()
  const queryClient = useQueryClient()
  useEffect(
    () =>
      leaveOnSessionExpiry({
        currentPath: () => (RN.Platform.OS === 'web' && typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : null),
        forgetSignedInState: () => {
          resetSubmissionGate()
          queryClient.clear()
        },
        openSignIn: () => {
          // Every pending save fails with 401 now; a mask must not hold the user back (WEB-40 guard).
          if (rootNavigation.isReady()) leaveWithoutGuards(() => rootNavigation.reset({ index: 0, routes: [{ name: 'Login', params: { expired: true } }] }))
        },
      }),
    [resetSubmissionGate, queryClient],
  )
}

export function RootNavigator() {
  useSessionExpiryRedirect()
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const baseNavTheme = t.mode === 'dark' ? DarkTheme : DefaultTheme
  const navTheme = {
    ...baseNavTheme,
    dark: t.mode === 'dark',
    colors: {
      ...baseNavTheme.colors,
      primary: t.color.funke,
      background: t.color.grund,
      card: t.color.karte,
      text: t.color.tinte,
      border: t.color.linie,
      notification: t.color.fehler,
    },
  }

  return (
    <NavigationContainer
      ref={rootNavigation}
      linking={linking}
      theme={navTheme}
      documentTitle={{
        formatter: (_options, route) => formatDocumentTitle(route?.name, tr),
      }}
    >
      <RootStack.Navigator screenOptions={{ headerShown: false }} screenLayout={guardedRoute}>
        <RootStack.Screen name="Splash" component={SplashRoute} />
        <RootStack.Screen name="Login" component={LoginRoute} />
        <RootStack.Screen name="Registration" component={RegistrationRoute} />
        <RootStack.Screen name="Onboarding" component={OnboardingRoute} />
        <RootStack.Screen name="App" component={GatedAppRoute} />
        <RootStack.Screen name="Device" component={GatedDeviceRoute} />
        <RootStack.Screen name="Legal" component={LegalRoute} />
        <RootStack.Screen name="Printout" component={GatedPrintoutRoute} />
        <RootStack.Screen name="Confirmation" component={GatedConfirmationRoute} />
        <RootStack.Screen name="PasswordReset" component={PasswordResetRoute} />
        <RootStack.Screen name="OauthConsent" component={GatedOauthConsentRoute} />
        <RootStack.Screen name="ReminderUnsubscribe" component={ReminderUnsubscribeRoute} />
      </RootStack.Navigator>
    </NavigationContainer>
  )
}
