import { useCallback, useEffect, useState } from 'react'
import { AppState, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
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

/**
 * The biometric lock of the native app (ADR-0122 rule 5): the lock screen over everything once it locks, and the
 * one-time offer after the first sign-in. Rendered over the app, which stays mounted underneath.
 */
export function BiometricLayer({ auth = biometricAuth, native = isNativeApp() }: { readonly auth?: BiometricAuth; readonly native?: boolean }) {
  if (!native) return null
  return <BiometricLayerNative auth={auth} />
}

function BiometricLayerNative({ auth }: { readonly auth: BiometricAuth }) {
  const { state } = useAccountSession()
  const lock = useBiometricLock({ appState: appStateSource, isEnabled: readBiometricLock, now: Date.now })
  return (
    <>
      {state.status === 'signed-in' ? <BiometricOffer auth={auth} /> : null}
      {lock.locked ? <LockScreen auth={auth} onUnlock={lock.unlock} /> : null}
    </>
  )
}

function LockScreen({ auth, onUnlock }: { readonly auth: BiometricAuth; readonly onUnlock: () => void }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const [failed, setFailed] = useState(false)

  const unlock = useCallback(async () => {
    setFailed(false)
    if (await auth.authenticate(tr('native.biometric.prompt'))) onUnlock()
    else setFailed(true)
  }, [auth, onUnlock, tr])

  // The system prompt opens by itself: the lock should cost one look, not one tap.
  useEffect(() => {
    void unlock()
  }, [unlock])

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
      <Button onPress={() => void unlock()} testID="biometrie-entsperren">
        {tr('native.biometric.unlock')}
      </Button>
    </View>
  )
}

/** Offered once, after the first sign-in on a device that can do it; the answer is remembered either way. */
function BiometricOffer({ auth }: { readonly auth: BiometricAuth }) {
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

  function decide(accept: boolean) {
    writeBiometricOffered()
    setVisible(false)
    if (accept) writeBiometricLock(true)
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
    ...StyleSheet.absoluteFillObject,
    backgroundColor: t.color.grund,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.space.s4,
    padding: t.space.s6,
  }
  const heading: TextStyle = { ...t.type.title, color: t.color.tinte, textAlign: 'center' }
  const body: TextStyle = { ...t.type.body, color: t.color.tinte2, textAlign: 'center' }
  const error: TextStyle = { ...t.type.body, color: t.color.fehler, textAlign: 'center' }
  const offerBackdrop: ViewStyle = { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', padding: t.space.s4 }
  const offerCard: ViewStyle = { padding: t.space.s4, gap: t.space.s3 }
  const offerHeading: TextStyle = { ...t.type.cardTitle, color: t.color.tinte }
  const offerBody: TextStyle = { ...t.type.body, color: t.color.tinte2 }
  return { overlay, heading, body, error, offerBackdrop, offerCard, offerHeading, offerBody }
}
