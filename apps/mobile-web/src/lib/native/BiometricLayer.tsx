import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { ABSOLUTE_FILL } from './layout'
import { useAccountSession } from '../../auth/useAccountSession'
import { biometricAuth, type BiometricAuth } from './biometricAuth'
import { readBiometricLock, readBiometricOffered, writeBiometricLock, writeBiometricOffered } from './biometricPreference'
import { isNativeApp } from './platform'
import { useBiometricLock, type AppStateSource } from './useBiometricLock'

const appStateSource: AppStateSource = {
  subscribe: (listener) => {
    const subscription = AppState.addEventListener('change', listener)
    return () => subscription.remove()
  },
}

interface BiometricLockState {
  readonly locked: boolean
  /** The last attempt failed; the curtain says so and offers another. */
  readonly failed: boolean
  readonly retry: () => void
}

const OPEN: BiometricLockState = { locked: false, failed: false, retry: () => undefined }
const BiometricLockContext = createContext<BiometricLockState>(OPEN)

/** Whether the app is locked right now; false in a browser. A layer that presents itself above the app hides while it is. */
export function useBiometricLocked(): boolean {
  return useContext(BiometricLockContext).locked
}

/**
 * The biometric lock of the native app (ADR-0122 rule 5). The provider holds the one lock state and asks the system
 * prompt once per lock; the curtain (`LockCurtain`) is drawn by every layer that can be on top: the root of the app
 * and each screen the navigation presents above it (`PresentedLayerCurtains`). On iOS a presented screen is a view
 * controller above the root view, so a curtain in the root alone would stay underneath an open sheet.
 */
export function BiometricLockProvider({
  children,
  auth = biometricAuth,
  native = isNativeApp(),
}: {
  readonly children: ReactNode
  readonly auth?: BiometricAuth
  readonly native?: boolean
}) {
  if (!native) return <>{children}</>
  return <BiometricLockProviderNative auth={auth}>{children}</BiometricLockProviderNative>
}

function BiometricLockProviderNative({ auth, children }: { readonly auth: BiometricAuth; readonly children: ReactNode }) {
  const { t: tr } = useTranslation(APP_NS)
  const lock = useBiometricLock({ appState: appStateSource, isEnabled: readBiometricLock, now: Date.now })
  const [failed, setFailed] = useState(false)
  const { unlock } = lock

  const attempt = useCallback(async () => {
    setFailed(false)
    if (await auth.authenticate(tr('native.biometric.prompt'))) unlock()
    else setFailed(true)
  }, [auth, unlock, tr])
  const attemptRef = useRef(attempt)
  attemptRef.current = attempt

  // The system prompt opens by itself, once per lock: the lock should cost one look, not one tap.
  useEffect(() => {
    if (lock.locked) void attemptRef.current()
  }, [lock.locked])

  const value = useMemo<BiometricLockState>(() => ({ locked: lock.locked, failed, retry: () => void attempt() }), [lock.locked, failed, attempt])
  return <BiometricLockContext.Provider value={value}>{children}</BiometricLockContext.Provider>
}

/** The lock screen, drawn over the layer it is rendered in while the app is locked. */
export function LockCurtain() {
  const { locked, failed, retry } = useContext(BiometricLockContext)
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  if (!locked) return null
  const styles = makeStyles(t)
  return (
    <View style={styles.overlay} testID="biometrie-sperre" accessibilityViewIsModal>
      <Text style={styles.heading} accessibilityRole="header">
        {tr('native.biometric.lockHeading')}
      </Text>
      <Text style={styles.body}>{tr('native.biometric.lockBody')}</Text>
      {failed ? (
        <Text style={styles.error} accessibilityRole="alert" testID="biometrie-sperre-fehler">
          {tr('native.biometric.failed')}
        </Text>
      ) : null}
      <Button onPress={retry} testID="biometrie-entsperren">
        {tr('native.biometric.unlock')}
      </Button>
    </View>
  )
}

/** Offered once, after the first sign-in on a device that can do it; the answer is remembered either way. */
export function BiometricOffer({ auth = biometricAuth, native = isNativeApp() }: { readonly auth?: BiometricAuth; readonly native?: boolean }) {
  const { state } = useAccountSession()
  if (!native || state.status !== 'signed-in') return null
  return <BiometricOfferCard auth={auth} />
}

function BiometricOfferCard({ auth }: { readonly auth: BiometricAuth }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (readBiometricOffered()) return
    let active = true
    void auth.isAvailable().then((available) => {
      if (active && available) setVisible(true)
    })
    return () => {
      active = false
    }
  }, [auth])

  if (!visible) return null

  function decide(turnOn: boolean) {
    writeBiometricOffered()
    setVisible(false)
    if (turnOn) writeBiometricLock(true)
  }

  async function accept() {
    // Switching it on proves the device can unlock: a lock the user cannot open would be a trap.
    if (await auth.authenticate(tr('native.biometric.setupPrompt'))) decide(true)
  }

  return (
    <View style={styles.offerBackdrop} testID="biometrie-angebot">
      <Card style={styles.offerCard}>
        <Text style={styles.offerHeading} accessibilityRole="header">
          {tr('native.biometric.offerHeading')}
        </Text>
        <Text style={styles.offerBody}>{tr('native.biometric.offerBody')}</Text>
        <Button onPress={() => void accept()} testID="biometrie-angebot-annehmen">
          {tr('native.biometric.offerAccept')}
        </Button>
        <Button variant="ghost" onPress={() => decide(false)} testID="biometrie-angebot-ablehnen">
          {tr('native.biometric.offerDecline')}
        </Button>
      </Card>
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const overlay: ViewStyle = {
    ...ABSOLUTE_FILL,
    backgroundColor: t.color.grund,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.space.s4,
    padding: t.space.s6,
  }
  const heading: TextStyle = { ...t.type.title, color: t.color.tinte, textAlign: 'center' }
  const body: TextStyle = { ...t.type.body, color: t.color.tinte2, textAlign: 'center' }
  const error: TextStyle = { ...t.type.body, color: t.color.fehler, textAlign: 'center' }
  const offerBackdrop: ViewStyle = { ...ABSOLUTE_FILL, justifyContent: 'flex-end', padding: t.space.s4 }
  const offerCard: ViewStyle = { padding: t.space.s4, gap: t.space.s3 }
  const offerHeading: TextStyle = { ...t.type.cardTitle, color: t.color.tinte }
  const offerBody: TextStyle = { ...t.type.body, color: t.color.tinte2 }
  return { overlay, heading, body, error, offerBackdrop, offerCard, offerHeading, offerBody }
}
