import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { Platform, RefreshControl, ScrollView, View, useWindowDimensions, type ScrollViewInstance, type ViewStyle } from 'react-native'
import { sideNavWidth, type Breakpoint, useTheme } from '@steuereule/ui'
import { makeStyles } from './CockpitScreen.styles'
import type { PullToRefresh } from './cockpitTypes'

const Layout = createContext<{ bp: Breakpoint; beside: boolean; short: boolean }>({ bp: 's', beside: false, short: false })
export const useCockpitLayout = () => useContext(Layout)

interface Props {
  bp: Breakpoint
  header: ReactNode
  headline: ReactNode
  children: ReactNode
  refresh: PullToRefresh
  page: string
}

/** Preserve the year picker, edits and confirmation dialogs when the keyboard or rotation changes the layout. */
export function HorizonFrame({ bp, header, headline, children, refresh, page }: Props) {
  const t = useTheme()
  const styles = makeStyles(t, bp)
  const { width, height } = useWindowDimensions()
  const rail = bp === 's' ? 0 : sideNavWidth(bp === 'm')
  const short = height > 0 && height < 620
  const beside = !!headline && bp !== 's' && (bp === 'l' || width > height) && width - rail >= 684
  const screen = useRef<ScrollViewInstance>(null)
  const work = useRef<ScrollViewInstance>(null)
  const stage = useRef<ScrollViewInstance>(null)
  useEffect(() => {
    for (const ref of [screen, work, stage]) ref.current?.scrollTo({ y: 0, animated: false })
  }, [page, beside])
  // Disabled web ScrollViews set touch-action:none and trap swipes inside the panel.
  const web = Platform.OS === 'web'
  const stacked: ViewStyle = { flexGrow: 0, flexShrink: 0, ...(web && { overflow: 'visible' }) }
  const column: ViewStyle = { width: '100%', maxWidth: 728, alignSelf: 'center' }
  // Keep the native wrappers stable. On web RefreshControl only clones the scroll styles into
  // a second scrollable div, outside scrollTo's reach when the panels change orientation.
  const pull = (active: boolean) => web ? undefined : <RefreshControl enabled={active} refreshing={active && refresh.pulling} onRefresh={refresh.onPull} />
  const layout: ViewStyle = beside
    ? { flexDirection: 'row', flex: 1, width: '100%' }
    : headline ? { width: '100%', flexGrow: 1 } : bp === 's' ? styles.screen : styles.wideScreen
  const panel: ViewStyle = beside
    ? { width: Math.min(484, Math.max(380, (width - rail) * 0.4)), flexGrow: 0, flexShrink: 0 }
    : stacked
  return <Layout.Provider value={{ bp, beside, short }}>
    <ScrollView ref={screen} testID="screen-container" scrollEnabled={web || !beside} contentContainerStyle={layout}
      keyboardShouldPersistTaps="handled" refreshControl={pull(!beside)} style={{ backgroundColor: t.color.grund, ...(web && beside && { overflow: 'hidden' }) }}>
      <ScrollView ref={stage} scrollEnabled={web || beside} style={beside ? { flex: 1, backgroundColor: t.color.nacht } : stacked}
        contentContainerStyle={beside ? { flexGrow: 1 } : headline ? undefined : column}>
        {header}
        {headline}
      </ScrollView>
      <ScrollView ref={work} scrollEnabled={web || beside} keyboardShouldPersistTaps="handled" style={panel}
        refreshControl={pull(beside)}
        contentContainerStyle={headline ? { ...column, paddingHorizontal: bp === 's' ? t.space.s4 : t.space.s5,
          paddingTop: beside ? t.space.s5 : t.space.s2, paddingBottom: t.space.s6 } : column}>
        <View testID={beside ? 'cockpit-beside' : 'cockpit-stacked'}>{children}</View>
      </ScrollView>
    </ScrollView>
  </Layout.Provider>
}
