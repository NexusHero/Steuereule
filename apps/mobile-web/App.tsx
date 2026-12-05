// The composition root: the app's long-lived clients and the providers around the root navigator. The routes
// live in src/navigation (RootNavigator and navigation/routes).
import { useEffect, type ReactNode } from 'react'
import * as RN from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { I18nextProvider } from 'react-i18next'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { ThemeProvider, useTheme } from '@steuereule/ui'
import { configureApiClient } from '@steuereule/api-client'
import { createAppI18n } from './src/i18n/app-i18n'
import { createAppAuthClient } from './src/auth/auth-client'
import { AuthClientProvider } from './src/auth/AuthClientProvider'
import { APP_QUERY_DEFAULTS } from './src/query-client'
import { useServerTaxYearSync } from './src/config/useServerTaxYearSync'
import { followNativeAppFocus } from './src/app-focus'
import { SubmissionGateProvider } from './src/navigation/SubmissionGateContext'
import { RootNavigator } from './src/navigation/RootNavigator'
import { AppearanceProvider, resolveThemeMode, useAppearance } from './src/lib/appearance'
import { useDocumentChrome } from './src/lib/useDocumentChrome'
import { syncHapticsPreferenceFromStorage } from './src/lib/hapticsPreference'
import { watchForSessionExpiry } from './src/net/sessionExpiry'
import { warnBeforeUnloadWithUnsavedWork } from './src/navigation/unsavedWork'
import { bootNativeApp } from './src/lib/native/bootNativeApp'
import { NativeGates } from './src/lib/native/NativeGates'
import { BiometricLockProvider, BiometricOffer } from './src/lib/native/BiometricLayer'
import { PdfEngineHost } from './src/lib/native/pdfEngine/PdfEngineHost'
import { NativeSessionEffects } from './src/lib/native/NativeSessionEffects'
import { WebPushSessionEffects } from './src/lib/webPush/WebPushSessionEffects'

const i18n = createAppI18n('de')
const queryClient = new QueryClient({ defaultOptions: APP_QUERY_DEFAULTS })
followNativeAppFocus()
syncHapticsPreferenceFromStorage()

const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:3000'
// Before the first request: in the native app this swaps in the fetch with version headers and bearer session.
const { fetchImpl } = bootNativeApp({ apiBaseUrl })
configureApiClient({ baseUrl: apiBaseUrl, onApiError: watchForSessionExpiry })

const authClient = createAppAuthClient(apiBaseUrl, fetchImpl)

export default function App() {
  useEffect(() => {
    syncHapticsPreferenceFromStorage()
  }, [])
  // WEB-40: closing or reloading the tab with a save on its way or typed input asks first.
  useEffect(() => (RN.Platform.OS === 'web' && typeof window !== 'undefined' ? warnBeforeUnloadWithUnsavedWork(window) : undefined), [])

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ServerTaxYearSync />
        <I18nextProvider i18n={i18n}>
          <AppearanceProvider>
            <ThemeBridge>
              <AuthClientProvider client={authClient} apiBaseUrl={apiBaseUrl}>
                <SubmissionGateProvider>
                  <ThemedShellFrame>
                    {/* The lock and the gates are drawn by every layer that can be on top (NativeGates, guardedSheetRoute). */}
                    <BiometricLockProvider>
                      <NativeGates>
                        <RootNavigator />
                        <NativeSessionEffects />
                        <WebPushSessionEffects />
                        <BiometricOffer />
                        <PdfEngineHost />
                      </NativeGates>
                    </BiometricLockProvider>
                  </ThemedShellFrame>
                </SubmissionGateProvider>
              </AuthClientProvider>
            </ThemeBridge>
          </AppearanceProvider>
        </I18nextProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  )
}

/** OPS-16: the running tax year follows the server's clock. */
function ServerTaxYearSync(): null {
  useServerTaxYearSync()
  return null
}

function ThemeBridge({ children }: { readonly children: ReactNode }) {
  const colorScheme = RN.useColorScheme()
  const { preference } = useAppearance()
  const mode = resolveThemeMode(preference, colorScheme)
  return <ThemeProvider mode={mode}>{children}</ThemeProvider>
}

function ThemedShellFrame({ children }: { readonly children: ReactNode }) {
  const t = useTheme()
  useDocumentChrome()

  return (
    <RN.View style={{ flex: 1, backgroundColor: t.color.grund }}>
      {children}
      <StatusBar style={t.mode === 'dark' ? 'light' : 'dark'} />
    </RN.View>
  )
}
