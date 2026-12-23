// The composition root: the app's long-lived clients and the providers around the root navigator. The routes
// live in src/navigation (RootNavigator and navigation/routes).
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import * as RN from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { I18nextProvider } from 'react-i18next'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Button, ThemeProvider, useTheme } from '@steuereule/ui'
import { taxWire } from '@steuereule/core/interview'
import { configureApiClient, resetCaseRevision, caseBlocked, clientUpdateRequired, onCaseConflict } from '@steuereule/api-client'
import { createAppI18n } from './src/i18n/app-i18n'
import { createAppAuthClient } from './src/auth/auth-client'
import { useAccountSession } from './src/auth/useAccountSession'
import { AuthClientProvider } from './src/auth/AuthClientProvider'
import { APP_QUERY_DEFAULTS } from './src/query-client'
import { useServerTaxYearSync } from './src/config/useServerTaxYearSync'
import { followNativeAppFocus } from './src/app-focus'
import { SubmissionGateProvider } from './src/routing/SubmissionGateContext'
import { RootNavigator } from './src/navigation/RootNavigator'
import { AppearanceProvider, resolveThemeMode, useAppearance } from './src/lib/appearance'
import { useDocumentChrome } from './src/lib/useDocumentChrome'
import { syncHapticsPreferenceFromStorage } from './src/lib/hapticsPreference'
import { watchForSessionExpiry } from './src/net/sessionExpiry'
import { warnBeforeUnloadWithUnsavedWork } from './src/routing/unsavedWork'
import { bootNativeApp } from './src/lib/native/bootNativeApp'
import { EmbeddedMaskContext } from './src/routing/EmbeddedMask'
import { embeddedMasks } from './src/navigation/deferredMasks'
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
configureApiClient({ taxWire, baseUrl: apiBaseUrl, onApiError: watchForSessionExpiry })

const authClient = createAppAuthClient(apiBaseUrl, fetchImpl)

function SessionBoundary() {
  const { state } = useAccountSession()
  const owner = state.status === 'signed-in' ? state.session.user.id : state.status === 'signed-out' ? null : undefined
  const last = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (owner === undefined) return
    if (last.current !== undefined && last.current !== owner) resetCaseRevision()
    last.current = owner
  }, [owner])
  return null
}

function SessionEffects() {
  const { state } = useAccountSession()
  const signedIn = state.status === 'signed-in'
  return (
    <>
      <NativeSessionEffects signedIn={signedIn} />
      <WebPushSessionEffects signedIn={signedIn} />
      <BiometricOffer signedIn={signedIn} />
    </>
  )
}

function ConflictBanner({ reload }: { reload: () => void }) {
  const t = useTheme()
  const blocked = useSyncExternalStore(onCaseConflict, caseBlocked, caseBlocked)
  const update = useSyncExternalStore(onCaseConflict, clientUpdateRequired, clientUpdateRequired)
  if (!blocked) return null
  const german = i18n.language.startsWith('de')
  return (
    <RN.View style={{ padding: 12, backgroundColor: t.color.grund }}>
      <RN.Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ ...t.type.small, color: t.color.tinte }}>
        {update ? (german
          ? 'Nicht gespeichert. Kopiere deine Eingaben. Aktualisiere die App oder lade die Webseite neu und prüfe deine Angaben vor dem Speichern.'
          : 'Not saved. Copy your edits. Update the app or reload the page and review your changes before saving.')
          : german
          ? 'Deine Steuerdaten wurden anderswo geändert. Speichern ist pausiert. Kopiere deine Eingaben vor dem Neuladen, sonst gehen sie verloren.'
          : 'Your tax data changed elsewhere. Saving is paused. Copy your edits before reloading or they will be lost.'}
      </RN.Text>
      <Button onPress={reload}>{german ? 'Neu laden' : 'Reload'}</Button>
    </RN.View>
  )
}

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
                <SessionBoundary />
                <SubmissionGateProvider>
                  <ThemedShellFrame>
                    {/* The lock and the gates are drawn by every layer that can be on top (NativeGates, guardedSheetRoute). */}
                    <BiometricLockProvider>
                      <NativeGates>
                        <EmbeddedMaskContext.Provider value={embeddedMasks}>
                          <RootNavigator />
                        </EmbeddedMaskContext.Provider>
                        <SessionEffects />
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
  const [generation, setGeneration] = useState(0)
  function reload() {
    if (RN.Platform.OS === 'web') return window.location.reload()
    resetCaseRevision()
    queryClient.clear()
    setGeneration(current => current + 1)
  }

  return (
    <RN.View style={{ flex: 1, backgroundColor: t.color.grund }}>
      <ConflictBanner reload={reload} />
      <RN.View key={generation} style={{ flex: 1 }}>{children}</RN.View>
      <StatusBar style={t.mode === 'dark' ? 'light' : 'dark'} />
    </RN.View>
  )
}
