import { useEffect, useState } from 'react'
import { Switch, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { biometricAuth, type BiometricAuth } from '../../lib/native/biometricAuth'
import { readBiometricLock, writeBiometricLock, writeBiometricOffered } from '../../lib/native/biometricPreference'
import { isNativeApp } from '../../lib/native/platform'
import { switchColors } from '../shared/switchColors'

/** The setting of the biometric lock (ADR-0122 rule 5). Only where the device can do it: never on the web. */
export function ProfileBiometricSection({ auth = biometricAuth, native = isNativeApp() }: { readonly auth?: BiometricAuth; readonly native?: boolean }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const [available, setAvailable] = useState(false)
  const [enabled, setEnabled] = useState<boolean>(() => readBiometricLock())

  useEffect(() => {
    if (!native) return
    let active = true
    void auth.isAvailable().then((ok) => active && setAvailable(ok))
    return () => {
      active = false
    }
  }, [auth, native])

  if (!native || !available) return null

  async function change(next: boolean) {
    // Turning it on needs a pass first, so the user cannot lock themselves out; turning it off is free.
    if (next && !(await auth.authenticate(tr('native.biometric.setupPrompt')))) return
    writeBiometricLock(next)
    writeBiometricOffered()
    setEnabled(next)
  }

  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <View style={styles.labelCol}>
          <Text style={styles.sectionTitle}>{tr('native.biometric.settingTitle')}</Text>
          <Text style={styles.description}>{tr('native.biometric.settingDescription')}</Text>
        </View>
        <Switch
          testID="profil-biometrie"
          accessibilityLabel={tr('native.biometric.settingTitle')}
          value={enabled}
          onValueChange={(value) => void change(value)}
          trackColor={switchColors(t).trackColor}
          thumbColor={t.color.karte}
        />
      </View>
    </Card>
  )
}

function makeStyles(t: UiTheme) {
  const card: ViewStyle = { marginTop: t.space.s4, padding: t.space.s4 }
  const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s3 }
  const labelCol: ViewStyle = { flex: 1, gap: t.space.s1 }
  const sectionTitle: TextStyle = { ...t.type.cardTitle, color: t.color.tinte }
  const description: TextStyle = { ...t.type.small, color: t.color.tinte2 }
  return { card, row, labelCol, sectionTitle, description }
}
