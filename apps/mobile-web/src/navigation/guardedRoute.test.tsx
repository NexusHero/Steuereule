// WEB-40: every navigator guards every route; a mask needs no container of its own to hold the user while a
// save is on its way, and a departure that must not wait (an expired session) passes.
import { useEffect } from 'react'
import { Text } from 'react-native'
import { afterEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { leaveWithoutGuards } from '../screens/shared/leaveGuard'
import { usePendingMutations } from '../screens/shared/usePendingMutations'
import { BiometricLockProvider } from '../lib/native/BiometricLayer'
import { forgetBiometricChoice, writeBiometricLock } from '../lib/native/biometricPreference'
import { renderInApp } from '../../test/test-render'
import { guardedRoute, guardedSheetRoute, guardedStackRoute } from './guardedRoute'

type Params = { Home: undefined; Printout: undefined; Sheet: undefined }
const Stack = createNativeStackNavigator<Params>()
const ref = createNavigationContainerRef<Params>()

let finishSave: () => void = () => {}

function Home() {
  return <Text>Start</Text>
}

/** A mask as the printout route shows it: no sheet, no provider of its own. */
function BareMask() {
  const { track } = usePendingMutations()
  useEffect(() => {
    track(new Promise<void>((resolve) => (finishSave = resolve)))
  }, [track])
  return <Text>Maske</Text>
}

function renderStack(layout: typeof guardedRoute) {
  render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <NavigationContainer ref={ref} initialState={{ routes: [{ name: 'Home' }, { name: 'Printout' }] }}>
        <Stack.Navigator screenLayout={layout}>
          <Stack.Screen name="Home" component={Home} />
          <Stack.Screen name="Printout" component={BareMask} />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>,
  )
}

describe.each([
  ['guardedRoute', guardedRoute],
  ['guardedStackRoute', guardedStackRoute],
])('%s', (_name, layout) => {
  it('holds the back of a route whose mask has a save on its way, until it settled', async () => {
    renderStack(layout)
    await screen.findByText('Maske')
    act(() => ref.goBack())
    expect(ref.getCurrentRoute()?.name).toBe('Printout')
    await act(async () => finishSave())
    await waitFor(() => expect(ref.getCurrentRoute()?.name).toBe('Home'))
  })

  it('lets a departure through that must not wait', async () => {
    renderStack(layout)
    await screen.findByText('Maske')
    act(() => leaveWithoutGuards(() => ref.reset({ index: 0, routes: [{ name: 'Home' }] })))
    expect(ref.getCurrentRoute()?.name).toBe('Home')
  })
})

describe('guardedStackRoute', () => {
  it('unmounts the route a later push buries, and mounts it again when the top one leaves', async () => {
    render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <NavigationContainer ref={ref}>
          <Stack.Navigator screenLayout={guardedStackRoute}>
            <Stack.Screen name="Home" component={Home} />
            <Stack.Screen name="Printout" component={() => <Text>Zweite</Text>} />
          </Stack.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>,
    )
    await screen.findByText('Start')
    act(() => ref.navigate('Printout'))
    await screen.findByText('Zweite')
    expect(screen.queryByText('Start')).toBeNull()
    act(() => ref.goBack())
    await screen.findByText('Start')
  })
})

describe('guardedSheetRoute', () => {
  afterEach(forgetBiometricChoice)

  // ADR-0122 rule 5: on iOS a modal route is a view controller above the root view, so the lock drawn in the root
  // would stay underneath it. The presented route draws the lock over itself.
  function renderLockedSheetStack(sheetLayout: typeof guardedStackRoute) {
    writeBiometricLock(true)
    const auth = { isAvailable: async () => true, authenticate: () => new Promise<boolean>(() => undefined) }
    renderInApp(
      <BiometricLockProvider auth={auth} native>
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
          <NavigationContainer ref={ref}>
            <Stack.Navigator screenLayout={guardedStackRoute}>
              <Stack.Screen name="Home" component={Home} />
              <Stack.Group screenOptions={{ presentation: 'transparentModal' }} screenLayout={sheetLayout}>
                <Stack.Screen name="Sheet" component={() => <Text>Kapital</Text>} />
              </Stack.Group>
            </Stack.Navigator>
          </NavigationContainer>
        </SafeAreaProvider>
      </BiometricLockProvider>,
    )
  }

  it('draws the lock over the presented route itself', async () => {
    renderLockedSheetStack(guardedSheetRoute)
    await screen.findByText('Start')
    expect(screen.queryByTestId('biometrie-sperre')).toBeNull()
    act(() => ref.navigate('Sheet'))
    await screen.findByText('Kapital')
    expect(screen.getAllByTestId('biometrie-sperre')).toHaveLength(1)
  })

  it('the stack layout alone leaves the presented route without it', async () => {
    renderLockedSheetStack(guardedStackRoute)
    act(() => ref.navigate('Sheet'))
    await screen.findByText('Kapital')
    expect(screen.queryByTestId('biometrie-sperre')).toBeNull()
  })
})
