import { createContext, useContext, type ReactNode } from 'react'
import { Linking, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { LockCurtain } from './BiometricLayer'
import { ABSOLUTE_FILL } from './layout'
import { currentNativePlatform, isNativeApp } from './platform'
import { storeUrlFor } from './storeUrls'
import { useConnectivity } from './useConnectivity'
import { useUpdateRequired } from './updateRequired'

type Gate = 'update-required' | 'offline' | null

/** Nothing blocks: in a browser, and anywhere outside `NativeGates`. */
const GateContext = createContext<Gate>(null)

/**
 * The two states that block the native app (ADR-0122): this version is too old for the API, or there is no
 * connection. Each is drawn over the app, which stays mounted underneath, so a form the user was in loses
 * nothing when the connection returns. On the web neither can happen and the children render alone.
 */
export function NativeGates({ children, native = isNativeApp() }: { readonly children: ReactNode; readonly native?: boolean }) {
  const updateRequired = useUpdateRequired()
  const online = useConnectivity()
  const gate: Gate = updateRequired ? 'update-required' : !online ? 'offline' : null
  if (!native) return <>{children}</>
  return (
    <GateContext.Provider value={gate}>
      <View style={{ flex: 1 }}>
        {children}
        <PresentedLayerCurtains />
      </View>
    </GateContext.Provider>
  )
}

/**
 * What blocks the app, drawn over the layer it is rendered in: the gate, and the biometric lock above it. The root of
 * the app renders it, and so does every screen the navigation presents above the root (`guardedSheetRoute`): on iOS a
 * presented screen is a view controller over the root view, so a curtain in the root alone would stay underneath it.
 * Renders nothing in a browser.
 */
export function PresentedLayerCurtains() {
  const gate = useContext(GateContext)
  return (
    <>
      {gate === 'update-required' ? <UpdateRequiredScreen /> : gate === 'offline' ? <OfflineNotice /> : null}
      <LockCurtain />
    </>
  )
}

export function UpdateRequiredScreen() {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const platform = currentNativePlatform()
  return (
    <View style={styles.overlay} testID="update-erforderlich" accessibilityViewIsModal>
      <Text style={styles.heading} accessibilityRole="header">
        {tr('native.update.heading')}
      </Text>
      <Text style={styles.body}>{tr('native.update.body')}</Text>
      {platform !== null ? (
        <Button onPress={() => void Linking.openURL(storeUrlFor(platform))} testID="update-erforderlich-store">
          {tr(platform === 'ios' ? 'native.update.openAppStore' : 'native.update.openPlayStore')}
        </Button>
      ) : null}
    </View>
  )
}

export function OfflineNotice() {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  return (
    <View style={styles.overlay} testID="offline-hinweis" accessibilityViewIsModal>
      <Text style={styles.heading} accessibilityRole="alert">
        {tr('native.offline.heading')}
      </Text>
      <Text style={styles.body}>{tr('native.offline.body')}</Text>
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
  return { overlay, heading, body }
}
