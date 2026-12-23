import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack'
import { deferredScreen } from './deferredScreen'
import { MasterDataScreen } from '../screens/master-data/MasterDataScreen'
import { useShellState } from '../routing/ShellState'
import { RequiresAccount } from './RequiresAccount'
import { guardedStackRoute } from './guardedRoute'
import type { ProfileStackParamList } from '../routing/routes'

const ProfileScreen = deferredScreen('ProfileScreen', async () => (await import('../screens/ProfileScreen')).ProfileScreen)
const SecurityScreen = deferredScreen('SecurityScreen', async () => (await import('../screens/security/SecurityScreen')).SecurityScreen)
const PrivacyScreen = deferredScreen('PrivacyScreen', async () => (await import('../screens/PrivacyScreen')).PrivacyScreen)
const Stack = createNativeStackNavigator<ProfileStackParamList>()

type Props<T extends keyof ProfileStackParamList> = NativeStackScreenProps<ProfileStackParamList, T>

function ProfileHomeRoute({ navigation }: Props<'ProfileHome'>) {
  const { onSignedOut } = useShellState()
  return (
    <ProfileScreen
      onOpenPrivacy={() => navigation.navigate('Privacy')}
      onOpenSecurity={() => navigation.navigate('Security')}
      onOpenMasterData={() => navigation.navigate('ProfileMasterData')}
      onSignedOut={onSignedOut}
    />
  )
}

function PrivacyRoute({ navigation }: Props<'Privacy'>) {
  const { onSignedOut } = useShellState()
  return <PrivacyScreen onBack={() => navigation.navigate('ProfileHome', undefined, { pop: true })} onAccountDeleted={onSignedOut} />
}

function SecurityRoute({ navigation }: Props<'Security'>) {
  return (
    <RequiresAccount>
      <SecurityScreen onBack={() => navigation.navigate('ProfileHome', undefined, { pop: true })} />
    </RequiresAccount>
  )
}

function ProfileMasterDataRoute({ navigation }: Props<'ProfileMasterData'>) {
  // WEB-43: the profile opens the master data of the year selected in the app. The stack lives in the shell, so
  // the year is always there; there is no fallback to a default year that would edit another year's data.
  const { taxYear } = useShellState()
  return (
    <RequiresAccount>
      <MasterDataScreen taxYear={taxYear} onBack={() => navigation.navigate('ProfileHome', undefined, { pop: true })} />
    </RequiresAccount>
  )
}

export function ProfileStack() {
  return (
    <Stack.Navigator initialRouteName="ProfileHome" screenOptions={{ headerShown: false }} screenLayout={guardedStackRoute}>
      <Stack.Screen name="ProfileHome" component={ProfileHomeRoute} />
      <Stack.Screen name="Privacy" component={PrivacyRoute} />
      <Stack.Screen name="Security" component={SecurityRoute} />
      <Stack.Screen name="ProfileMasterData" component={ProfileMasterDataRoute} />
    </Stack.Navigator>
  )
}
