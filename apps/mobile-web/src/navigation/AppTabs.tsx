import { OpenBusiness } from '../screens/advisor/BusinessLink'
import { guardedRoute } from './guardedRoute'
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { createBottomTabNavigator, type BottomTabBarProps, type BottomTabScreenProps } from '@react-navigation/bottom-tabs'
import {
  getFocusedRouteNameFromRoute,
  StackActions,
  useIsFocused,
  type NavigationHelpers,
  type TabNavigationState,
} from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Text, View, useWindowDimensions } from 'react-native'
import { BesideNavigation, OwlGlyph, SideNav, TabBar, TAB_ICON_PATHS, sideNavWidth, tabBarClearance, useBreakpoint, useTheme, type TabItem } from '@steuereule/ui'
import { APP_NS } from '../i18n/resources'
import { TabIcon } from '../icons/TabIcon'
import { OwlMark } from '../marks/OwlMark'
import { useAccountSession } from '../auth/useAccountSession'
import { ErrorState, LoadingState } from '../screens/shared/ScreenState'
import { setOwlVisible, useOwlUnread, useOwlVisible } from '../screens/advisor/owlUnread'
import { useOwlUnreadOnServer } from '../screens/advisor/owlUnreadOnServer'
import { deferredScreen } from './deferredScreen'
import { CockpitStack } from './CockpitStack'
import { HistoryStack } from './HistoryStack'
import { ProfileStack } from './ProfileStack'
import { useShellState } from '../routing/ShellState'
import { isSheetRouteName, type AppTabParamList } from '../routing/routes'

type TabId = 'cockpit' | 'eule' | 'belege' | 'verlauf' | 'profil'
type TabRouteName = keyof AppTabParamList

const TAB_ROUTE_FOR_ID: Readonly<Record<TabId, TabRouteName>> = {
  cockpit: 'Cockpit',
  eule: 'Owl',
  belege: 'Receipts',
  verlauf: 'History',
  profil: 'Profile',
}

const TAB_ID_FOR_ROUTE: Readonly<Record<TabRouteName, TabId>> = {
  Cockpit: 'cockpit',
  Owl: 'eule',
  Receipts: 'belege',
  History: 'verlauf',
  Profile: 'profil',
}

const OwlModeScreen = deferredScreen('OwlModeScreen', async () => (await import('../screens/advisor/OwlModeScreen')).OwlModeScreen)
const ReceiptsScreen = deferredScreen<{ filterRequest: AppTabParamList['Receipts'] }>('ReceiptsScreen', async () => (await import('../screens/receipts/ReceiptsScreen')).ReceiptsScreen)

const Tab = createBottomTabNavigator<AppTabParamList>()

/**
 * The form of the app's navigation per breakpoint (Graphit): the floating bar on a phone, a narrow
 * rail (icon over label) on a tablet, the full rail with the brand on a desktop.
 */
type NavigationForm = 'bar' | 'compact' | 'wide'
/**
 * One form per breakpoint, the same on every tab: a rail that changes width between tabs moves the whole
 * page under the pointer (design audit #682). The owl makes room for its chat with its own collapsible
 * conversation list, not by narrowing the app's navigation.
 */
function navigationForm(bp: ReturnType<typeof useBreakpoint>): NavigationForm {
  if (bp === 's') return 'bar'
  return bp === 'l' ? 'wide' : 'compact'
}

/** Whether a sheet lies over the Cockpit. */
function isSheetOpen(state: TabNavigationState<AppTabParamList>): boolean {
  const activeTabRoute = state.routes[state.index]
  return activeTabRoute?.name === 'Cockpit' && isSheetRouteName(getFocusedRouteNameFromRoute(activeTabRoute))
}

/**
 * Whether the navigation takes room. A sheet covers the screen it opened from: the bar steps aside, while a
 * rail keeps its room under the sheet's veil, because taking it away moved the whole page behind the sheet. A page below the profile takes the whole phone screen, where the bar would lie on its
 * content; beside a rail there is room for both, and the rail stays as the way back to the other tabs.
 */
function isTabBarVisible(state: TabNavigationState<AppTabParamList>, form: NavigationForm): boolean {
  const activeTabRoute = state.routes[state.index]
  if (activeTabRoute?.name === 'Cockpit') {
    return form !== 'bar' || !isSheetOpen(state)
  }
  if (activeTabRoute?.name !== 'Profile') return true
  const focusedProfile = getFocusedRouteNameFromRoute(activeTabRoute) ?? 'ProfileHome'
  return focusedProfile === 'ProfileHome' || form !== 'bar'
}

function TabNavigatorSync({
  state,
  navigation,
  children,
}: {
  readonly state: TabNavigationState<AppTabParamList>
  readonly navigation: NavigationHelpers<AppTabParamList>
  readonly children: ReactNode
}) {
  const { registerTabNavigator, setFocusedTab } = useShellState()
  const activeName = state.routes[state.index]?.name ?? 'Cockpit'

  useEffect(() => {
    registerTabNavigator(navigation)
    return () => registerTabNavigator(null)
  }, [navigation, registerTabNavigator])

  useEffect(() => {
    setFocusedTab(activeName)
  }, [activeName, setFocusedTab])

  return <>{children}</>
}


function AppNavigation({ state, navigation, insets }: BottomTabBarProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const bp = useBreakpoint()
  // An answer waits: one that arrived on this visit while the user was elsewhere, or one the server
  // kept from before. On the owl's own screen the mark would point at where the user already is.
  const arrivedOnThisVisit = useOwlUnread()
  const owlVisible = useOwlVisible()
  const { taxYear } = useShellState()
  const { state: account } = useAccountSession()
  const keptByServer = useOwlUnreadOnServer(taxYear, account.status === 'signed-in')
  const owlUnread = !owlVisible && (arrivedOnThisVisit || keptByServer)

  const activeRouteName = (state.routes[state.index]?.name ?? 'Cockpit') as TabRouteName
  const form = navigationForm(bp)
  if (!isTabBarVisible(state as TabNavigationState<AppTabParamList>, form)) return null

  const rail = form !== 'bar'
  const activeTab = TAB_ID_FOR_ROUTE[activeRouteName]
  const iconColor = (id: TabId) => (id === activeTab ? t.color.tinte : t.color.tinte2)
  const barGround = t.mode === 'dark' ? t.color.linieWeich : t.color.karte
  const owlGround = rail
    ? activeTab === 'eule' ? t.color.linieWeich : t.color.grund
    : activeTab === 'eule' ? t.color.kiWeich : barGround

  const tabs: TabItem[] = [
    { id: 'cockpit', label: tr('tabs.cockpit'), icon: <TabIcon path={TAB_ICON_PATHS.cockpit} color={iconColor('cockpit')} /> },
    {
      id: 'eule',
      label: tr('tabs.eule'),
      ...(owlUnread ? { badge: tr('tabs.euleUngelesen') } : {}),
      icon: <OwlGlyph size={22} ink={t.mode === 'dark' ? t.color.funke : t.color.tinte} ground={owlGround} testID="tab-icon-eule" />,
    },
    { id: 'belege', label: tr('tabs.belege'), icon: <TabIcon path={TAB_ICON_PATHS.belege} color={iconColor('belege')} /> },
    { id: 'verlauf', label: tr('tabs.verlauf'), icon: <TabIcon path={TAB_ICON_PATHS.verlauf} color={iconColor('verlauf')} /> },
    { id: 'profil', label: tr('tabs.profil'), icon: <TabIcon path={TAB_ICON_PATHS.profil} color={iconColor('profil')} /> },
  ]

  function handleChange(id: string) {
    const routeName = TAB_ROUTE_FOR_ID[id as TabId]
    const targetRoute = state.routes.find((r) => r.name === routeName)
    if (!targetRoute) return

    const event = navigation.emit({
      type: 'tabPress',
      target: targetRoute.key,
      canPreventDefault: true,
    })
    if (event.defaultPrevented) return

    const isFocused = state.index === state.routes.indexOf(targetRoute)
    if (isFocused) {
      // Prevent NativeStack's built-in rAF tabPress listener from firing a second delayed POP_TO_TOP.
      event.preventDefault()
      const nested = targetRoute.state
      if (nested?.key && nested.routes.length > 1) {
        navigation.dispatch({ ...StackActions.popToTop(), target: nested.key })
      } else if (targetRoute.name === 'Cockpit') {
        const activeChild = nested?.routes[nested.index ?? 0]?.name ?? 'CockpitHome'
        if (activeChild !== 'CockpitHome') navigation.navigate('Cockpit', { screen: 'CockpitHome' })
      } else if (targetRoute.name === 'Profile') {
        const activeChild = nested?.routes[nested.index ?? 0]?.name ?? 'ProfileHome'
        if (activeChild !== 'ProfileHome') navigation.navigate('Profile', { screen: 'ProfileHome' })
      }
      return
    }
    navigation.navigate(targetRoute.name)
  }

  if (rail) {
    const compact = form === 'compact'
    const brand = (
      // Without the written name the owl alone is the brand: then it is an image with that name
      // (a label on a plain group is not allowed, WCAG 4.1.2).
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.s3 }} {...(compact ? { role: 'img' as const, 'aria-label': `${tr('brand.steuer')}${tr('brand.eule')}` } : {})}>
        <OwlMark variant="tinte" size={30} />
        {compact ? null : <Text style={{ ...t.type.cardTitle, color: t.color.tinte }}>{`${tr('brand.steuer')}${tr('brand.eule')}`}</Text>}
      </View>
    )
    return <SideNav tabs={tabs} active={activeTab} onChange={handleChange} header={brand} compact={compact} insets={insets} covered={isSheetOpen(state as TabNavigationState<AppTabParamList>)} testID="app-seitennavigation" />
  }
  return <TabBar tabs={tabs} active={activeTab} onChange={handleChange} bottomInset={insets.bottom} />
}

function OwlRoute({ navigation }: BottomTabScreenProps<AppTabParamList, 'Owl'>) {
  // Seeing the owl reads what waited; an answer that arrives while it is on screen is not marked.
  const focused = useIsFocused()
  useEffect(() => {
    setOwlVisible(focused)
    return () => setOwlVisible(false)
  }, [focused])
  const { taxYear, onRegister, onLogin } = useShellState()
  const { state: sessionState, retry } = useAccountSession()
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  // NR-16: while the session is checked the guest gate must not flash, and a check that failed (offline/5xx)
  // is not "Dafür brauchst du ein Konto" for a signed-in user.
  if (sessionState.status === 'loading') return <LoadingState bp={bp} label={tr('eule.loading')} />
  if (sessionState.status === 'unknown') {
    return (
      <ErrorState
        bp={bp}
        heading={tr('apiFehler.loadHeading')}
        message={tr(sessionState.reason === 'unreachable' ? 'apiFehler.offline' : 'apiFehler.server')}
        retryLabel={tr('apiFehler.retry')}
        onRetry={() => void retry()}
      />
    )
  }
  return (
    <OpenBusiness.Provider value={(year, target) => navigation.navigate('Cockpit', {
      screen: 'Business', params: { year, ...(target ? { page: 'buch', person: target.person, betrieb: String(target.business) } : {}) },
    })}>
    <OwlModeScreen
      taxYear={taxYear}
      isGuest={sessionState.status !== 'signed-in'}
      onRegister={onRegister}
      onLogin={onLogin}
      onDone={() => navigation.navigate('Cockpit')}
    />
    </OpenBusiness.Provider>
  )
}

function ReceiptRoute({ route }: BottomTabScreenProps<AppTabParamList, 'Receipts'>) {
  return <ReceiptsScreen filterRequest={route.params} />
}

export function AppTabs({ guestNotice }: { readonly guestNotice?: ReactNode }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const bp = useBreakpoint()
  const { width } = useWindowDimensions()
  const railForm = navigationForm(bp)
  // The room the screens have beside the rail; none of it is taken on a phone, where the navigation is a bar.
  const room = railForm === 'bar' ? null : width - sideNavWidth(railForm === 'compact', insets.left)

  return (
    <BesideNavigation room={room}>
    <Tab.Navigator
      initialRouteName="Cockpit"
      screenLayout={guardedRoute}
      layout={({ state, navigation, children }) => (
        <TabNavigatorSync state={state} navigation={navigation}>
          {children}
        </TabNavigatorSync>
      )}
      tabBar={(props) => <AppNavigation {...props} />}
      screenOptions={({ navigation }) => {
        const form = navigationForm(bp)
        const tabState = navigation.getState() as TabNavigationState<AppTabParamList>
        const showsTabBar = isTabBarVisible(tabState, form)
        return {
          // A guest can sign in from any tab. Keep the notice in the scene beside the full-height rail.
          headerShown: guestNotice != null && navigation.isFocused(),
          header: () => guestNotice,
          sceneStyle: {
            flex: 1,
            backgroundColor: t.color.grund,
            // The navigation takes its room from the screen: under it as a bar, left of it as a rail.
            paddingBottom: showsTabBar && form === 'bar' ? tabBarClearance(t, insets.bottom) : 0,
            paddingLeft: showsTabBar && form !== 'bar' ? sideNavWidth(form === 'compact', insets.left) : 0,
            // Keep inactive tabs hidden in layout/focus order and jsdom visibility checks (BottomTabView
            // only toggles zIndex and aria-hidden when react-native-screens is inactive on web).
            display: navigation.isFocused() ? 'flex' : 'none',
          },
        }
      }}
    >
      <Tab.Screen name="Cockpit" component={CockpitStack} />
      <Tab.Screen name="Owl" component={OwlRoute} />
      <Tab.Screen name="Receipts" component={ReceiptRoute} />
      <Tab.Screen name="History" component={HistoryStack} />
      <Tab.Screen name="Profile" component={ProfileStack} />
    </Tab.Navigator>
    </BesideNavigation>
  )
}
