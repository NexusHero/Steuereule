// The root routes around the app itself: the way in (splash, sign-in, registration, onboarding, password reset),
// the legal pages, and the pages another device or client opens (device approval, OAuth consent).
import { authCapabilitiesControllerPrepareGuest, resetCaseRevision } from '@steuereule/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { rememberPendingPath, rememberReturnTo } from '../../routing/sessionMemory'
import { useEffect, useState } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { SplashScreen } from '../../screens/SplashScreen'
import { ACCOUNT_REMOVED_ERROR, LoginScreen } from '../../screens/login/public/LoginScreen'
import { RegistrationScreen } from '../../screens/RegistrationScreen'
import { deferredScreen } from '../deferredScreen'
import { operatorFromEnv, LEGAL_PAGES } from '../../screens/legal/texts'
import { isNativeApp } from '../../lib/native/platform'
import { carryAssistantSignIn } from '../../auth/assistant-sign-in'
import { useAccountSession } from '../../auth/useAccountSession'
import { clearPendingVerification } from '../../auth/pendingVerification'
import { resetSessionExpiry } from '../../net/sessionExpiry'
import type { RootStackParamList } from '../../routing/routes'

const OnboardingScreen = deferredScreen('OnboardingScreen', async () => (await import('../../screens/OnboardingScreen')).OnboardingScreen)
const LegalScreen = deferredScreen('LegalScreen', async () => (await import('../../screens/legal/LegalScreen')).LegalScreen)
const PasswordResetScreen = deferredScreen('PasswordResetScreen', async () => (await import('../../screens/PasswordResetScreen')).PasswordResetScreen)
const UnsubscribeScreen = deferredScreen('UnsubscribeScreen', async () => (await import('../../screens/reminders/UnsubscribeScreen')).UnsubscribeScreen)
const DeviceScreen = deferredScreen('DeviceScreen', async () => (await import('../../screens/device/DeviceScreen')).DeviceScreen)
const OauthConsentScreen = deferredScreen('OauthConsentScreen', async () => (await import('../../screens/oauth/OauthConsentScreen')).OauthConsentScreen)

export function SplashRoute({ navigation }: NativeStackScreenProps<RootStackParamList, 'Splash'>) {
  // Someone already signed in who opens `/` goes to the app, not to the sign-in form (WEB-6).
  const { state } = useAccountSession()
  const signedIn = state.status === 'signed-in'
  useEffect(() => {
    if (signedIn) navigation.replace('App')
  }, [signedIn, navigation])
  return <SplashScreen onAdvance={() => navigation.replace(signedIn ? 'App' : 'Login')} />
}

export function LoginRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Login'>) {
  const cache = useQueryClient()
  async function enterGuest() {
    await authCapabilitiesControllerPrepareGuest()
    await cache.cancelQueries()
    cache.clear()
    resetCaseRevision()
    rememberReturnTo(null)
    rememberPendingPath(null)
    resetSessionExpiry()
    navigation.replace('App', { start: 'interview' })
  }
  return (
    <LoginScreen
      startWithForgot={Boolean(route.params?.forgot)}
      sessionExpired={Boolean(route.params?.expired)}
      emailVerified={route.params?.bestaetigt === '1'}
      accountRemoved={route.params?.error === ACCOUNT_REMOVED_ERROR}
      verificationFailed={Boolean(route.params?.error) && route.params?.error !== ACCOUNT_REMOVED_ERROR && route.params?.sozial !== '1'}
      providerRetired={route.params?.error === 'PASSKEY_REQUIRED' && route.params?.sozial === '1'}
      socialSignInFailed={route.params?.error !== 'PASSKEY_REQUIRED' && Boolean(route.params?.error) && route.params?.sozial === '1'}
      onDone={() => {
        clearPendingVerification()
        resetSessionExpiry()
        navigation.replace('App')
      }}
      onGuest={enterGuest}
      onRegister={() => carryAssistantSignIn('/registrierung') || navigation.replace('Registration')}
      onLegal={(page) => navigation.navigate('Legal', { page })}
    />
  )
}

export function RegistrationRoute({ navigation }: NativeStackScreenProps<RootStackParamList, 'Registration'>) {
  return (
    <RegistrationScreen
      onDone={() => navigation.replace('Onboarding')}
      onLogin={() => carryAssistantSignIn('/login') || navigation.replace('Login')}
      onLegal={(page) => navigation.navigate('Legal', { page })}
    />
  )
}

export function OnboardingRoute({ navigation }: NativeStackScreenProps<RootStackParamList, 'Onboarding'>) {
  return <OnboardingScreen onDone={() => navigation.replace('App')} />
}

const OPERATOR = operatorFromEnv({
  EXPO_PUBLIC_BETREIBER_NAME: process.env.EXPO_PUBLIC_BETREIBER_NAME,
  EXPO_PUBLIC_BETREIBER_ANSCHRIFT: process.env.EXPO_PUBLIC_BETREIBER_ANSCHRIFT,
  EXPO_PUBLIC_BETREIBER_EMAIL: process.env.EXPO_PUBLIC_BETREIBER_EMAIL,
  EXPO_PUBLIC_BETREIBER_VERTRETEN: process.env.EXPO_PUBLIC_BETREIBER_VERTRETEN,
  EXPO_PUBLIC_BETREIBER_USTID: process.env.EXPO_PUBLIC_BETREIBER_USTID,
})

export function LegalRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Legal'>) {
  const page = LEGAL_PAGES.includes(route.params?.page) ? route.params.page : 'impressum'
  return (
    <LegalScreen
      page={page}
      operator={OPERATOR}
      onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.replace('Login'))}
      onPage={(next) => navigation.setParams({ page: next })}
    />
  )
}

export function DeviceRoute({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'Device'>) {
  return <DeviceScreen userCode={route.params?.user_code} onProfile={() => navigation.replace('App', { screen: 'Profile', params: { screen: 'ProfileHome' } })} />
}

export function PasswordResetRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'PasswordReset'>) {
  // The token is read once into state and taken out of the address, so it neither stays in the
  // browser history nor gets copied along with the URL.
  const [token] = useState(() => route.params?.token)
  useEffect(() => {
    if (route.params?.token !== undefined || route.params?.error !== undefined) {
      navigation.setParams({ token: undefined, error: undefined })
    }
  }, [navigation, route.params?.token, route.params?.error])
  return (
    <PasswordResetScreen
      token={token}
      onDone={() => navigation.replace('Login')}
      onRequestNew={() => navigation.replace('Login', { forgot: true })}
    />
  )
}

export function OauthConsentRoute({ route }: NativeStackScreenProps<RootStackParamList, 'OauthConsent'>) {
  // A browser reads the signed request off its address bar as it is. The app has none: the link that opened it
  // carried the request, and React Navigation hands its query over as the route's params.
  const oauthQuery = isNativeApp() && route.params ? new URLSearchParams(route.params as Record<string, string>).toString() : undefined
  return <OauthConsentScreen clientId={route.params?.client_id} scope={route.params?.scope} oauthQuery={oauthQuery} />
}

export function ReminderUnsubscribeRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'ReminderUnsubscribe'>) {
  // As with the password reset: the token is read once and taken out of the address, so it stays out of the history.
  const [token] = useState(() => route.params?.token)
  useEffect(() => {
    if (route.params?.token !== undefined) navigation.setParams({ token: undefined })
  }, [navigation, route.params?.token])
  return <UnsubscribeScreen token={token} onOpenProfile={() => navigation.navigate('App', { screen: 'Profile', params: { screen: 'ProfileHome' } })} />
}
