// The two cockpit routes that open a value's mask in place (H2-2, WEB-18): the printout and „Prüfen & bestätigen“.
// What each request opens, what the mask is handed, and that coming back shows the route's own screen again.
// The masks are stand-ins: this tests the wiring, not their content.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { locateQuestion } from '@steuereule/core'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { stubArgs, stubScreen } from '../../../test/stubs/stubScreen'
import { SubmissionGateProvider } from '../../routing/SubmissionGateContext'
import type { AppTabParamList, CockpitStackParamList } from '../../routing/routes'
import { PrintoutRoute } from './PrintoutRoute'
import { ConfirmationRoute } from './ConfirmationRoute'

vi.mock('../../documents/usePlausibility', () => ({
  usePlausibility: () => ({ status: 'ready', conflicts: [], notices: [] }),
}))
vi.mock('../../screens/printout/GlassFormPreview', async () => ({ GlassFormPreview: (await import('../../../test/stubs/stubScreen')).stubScreen('preview') }))
vi.mock('../../screens/confirmation/ConfirmationScreen', async () => ({ ConfirmationScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('confirmation') }))
vi.mock('../../screens/assessment/AssessmentScreen', async () => ({ AssessmentScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('assessment') }))
vi.mock('../../screens/capital/CapitalScreen', async () => ({ CapitalScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('capital') }))
vi.mock('../../screens/rental/RentalScreen', async () => ({ RentalScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('rental') }))
vi.mock('../../screens/children/ChildrenScreen', async () => ({ ChildrenScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('children') }))
vi.mock('../../screens/master-data/MasterDataScreen', async () => ({ MasterDataScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('masterdata') }))
vi.mock('../../screens/lstb/LstbScreen', async () => ({ LstbScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('lstb') }))
vi.mock('../../screens/workdays/WorkdaysScreen', async () => ({ WorkdaysScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('workdays') }))
vi.mock('../../screens/cross-border/CrossBorderScreen', async () => ({ CrossBorderScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('crossborder') }))
vi.mock('../../screens/pension/PensionerScreen', async () => ({ PensionerScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('pension') }))
vi.mock('../../screens/catalog/CatalogScreen', async () => ({ CatalogScreen: (await import('../../../test/stubs/stubScreen')).stubScreen('catalog') }))

const YEAR = 2025
// The shape of the shell: the routes live in the cockpit's stack, the profile is a tab beside it.
const Tabs = createNativeStackNavigator<AppTabParamList>()
const Stack = createNativeStackNavigator<CockpitStackParamList>()
const navigationRef = createNavigationContainerRef<AppTabParamList>()
const HomeStub = stubScreen('home')
const ProfileStub = stubScreen('profile')
let initialRoute: 'Printout' | 'Confirmation' = 'Printout'

function CockpitStub() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName={initialRoute}>
      <Stack.Screen name="CockpitHome" component={HomeStub} />
      <Stack.Screen name="Printout" component={PrintoutRoute} initialParams={{ year: String(YEAR) }} />
      <Stack.Screen name="Confirmation" component={ConfirmationRoute} initialParams={{ year: String(YEAR) }} />
    </Stack.Navigator>
  )
}

function renderRoute(name: 'Printout' | 'Confirmation') {
  initialRoute = name
  renderWithQuery(
    <SubmissionGateProvider>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <NavigationContainer ref={navigationRef}>
          <Tabs.Navigator screenOptions={{ headerShown: false }}>
            <Tabs.Screen name="Cockpit" component={CockpitStub} />
            <Tabs.Screen name="Profile" component={ProfileStub} />
          </Tabs.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>
    </SubmissionGateProvider>,
  )
}

const press = (name: string, prop: string, ...args: unknown[]) => {
  if (args.length > 0) stubArgs.set(`${name}.${prop}`, args)
  fireEvent.click(screen.getByTestId(`stub-${name}-${prop}`))
}
const propsOf = (name: string) => JSON.parse(screen.getByTestId(`stub-${name}-props`).textContent ?? '{}') as Record<string, unknown>
const callbacksOf = (name: string) =>
  screen
    .getAllByTestId(new RegExp(`^stub-${name}-on`))
    .map((element) => element.getAttribute('data-testid')!.slice(`stub-${name}-`.length))
    .sort()

beforeEach(() => {
  stubArgs.clear()
  server.use(
    http.get('*/v1/steuerjahre/2025/freischaltung', () => HttpResponse.json({ status: 'offen' })),
    http.get('*/v1/steuerjahre/2025/ausdruck/pruefung', () => HttpResponse.json({ missing: ['iban', 'kinder', 'grenzgaenger', 'kapital', 'vermietung', 'riester'] })),
  )
})

describe('the printout opens the mask a value lives on', () => {
  it.each([
    ['lstb', 'lstb', ['onBack', 'onDone']],
    ['commute', 'workdays', ['onBack', 'onDone']],
    ['rente', 'pension', ['onBack', 'onDone']],
    ['chLohnausweis', 'crossborder', ['onBack', 'onDone']],
    ['kapital', 'capital', ['onBack', 'onDone']],
    ['vermietung', 'rental', ['onBack', 'onDone']],
    ['kind', 'children', ['onBack', 'onDone']],
    ['interview', 'catalog', ['onBack', 'onDone']],
    ['stammdaten', 'masterdata', ['onBack']],
    ['profil', 'masterdata', ['onBack']],
    ['kopplung', 'masterdata', ['onBack']],
    ['assessment', 'masterdata', ['onBack']],
  ])('inspecting a %s value opens %s, and each way back returns to the printout', async (target, mask, callbacks) => {
    renderRoute('Printout')
    await screen.findByTestId('stub-preview')
    for (const callback of callbacks) {
      press('preview', 'onInspectField', target, 'feld')
      await screen.findByTestId(`stub-${mask}`)
      expect(propsOf(mask)).toMatchObject({ taxYear: YEAR })
      expect(callbacksOf(mask)).toEqual(callbacks)
      press(mask, callback)
      await screen.findByTestId('stub-preview')
    }
  })

  it('opens the right entry for an interview value in the printout', async () => {
    renderRoute('Printout')
    await screen.findByTestId('stub-preview')
    press('preview', 'onInspectField', 'interview', 'dhf-miete')
    await screen.findByTestId('stub-catalog')
    expect(propsOf('catalog')).toEqual({ entry: 'lebenslagen', focusStep: 'dhf', taxYear: YEAR, revisit: true })
  })

  it.each([
    ['Angaben ergänzen', 'masterdata'],
    ['Kinder-Angaben ergänzen', 'children'],
    ['Grenzgänger-Angaben ergänzen', 'crossborder'],
    ['Kapital-Angaben ergänzen', 'capital'],
    ['Vermietungs-Angaben ergänzen', 'rental'],
    ['Riester-Angaben ergänzen', 'catalog'],
  ])('„%s“ opens %s and coming back shows the printout', async (label, mask) => {
    renderRoute('Printout')
    fireEvent.click(await screen.findByText(label))
    await screen.findByTestId(`stub-${mask}`)
    press(mask, mask === 'masterdata' ? 'onBack' : 'onDone')
    await screen.findByTestId('stub-preview')
  })
})

describe('„Prüfen & bestätigen“ opens the mask a value lives on', () => {
  it.each([
    ['stammdaten', 'masterdata', ['onBack']],
    ['kopplung', 'masterdata', ['onBack']],
    ['commute', 'workdays', ['onBack', 'onDone']],
    ['chLohnausweis', 'crossborder', ['onBack', 'onDone']],
    ['kind', 'children', ['onBack', 'onDone']],
    ['assessment', 'assessment', ['onBack', 'onDone']],
    ['lstb', 'lstb', ['onBack', 'onDone', 'onSwitchTaxYear']],
    ['rente', 'pension', ['onBack', 'onDone']],
    ['kapital', 'capital', ['onBack', 'onDone']],
    ['vermietung', 'rental', ['onBack', 'onDone']],
    ['interview', 'catalog', ['onBack', 'onDone']],
  ])('%s opens %s, and each way back returns to the confirmation', async (form, mask, callbacks) => {
    renderRoute('Confirmation')
    await screen.findByTestId('stub-confirmation')
    for (const callback of callbacks.filter((name) => name !== 'onSwitchTaxYear')) {
      press('confirmation', 'onOpenScreen', form, undefined)
      await screen.findByTestId(`stub-${mask}`)
      expect(propsOf(mask)).toMatchObject({ taxYear: YEAR })
      expect(callbacksOf(mask)).toEqual(callbacks)
      press(mask, callback)
      await screen.findByTestId('stub-confirmation')
    }
  })

  it('an interview value with a known question opens the page that holds it', async () => {
    const located = locateQuestion('dhf-miete')
    expect(located).not.toBeNull()
    renderRoute('Confirmation')
    await screen.findByTestId('stub-confirmation')
    press('confirmation', 'onOpenScreen', 'interview', 'dhf-miete')
    await screen.findByTestId('stub-catalog')
    expect(propsOf('catalog')).toEqual({ entry: located!.entry, focusStep: located!.step, taxYear: YEAR, revisit: true })
  })

  it('an interview value without a field opens the minimal gate', async () => {
    renderRoute('Confirmation')
    await screen.findByTestId('stub-confirmation')
    press('confirmation', 'onOpenScreen', 'interview', undefined)
    await screen.findByTestId('stub-catalog')
    expect(propsOf('catalog')).toEqual({ entry: 'minimal-gate', taxYear: YEAR, revisit: true })
  })

  it('switching the year in the LStB switches the year of the confirmation', async () => {
    renderRoute('Confirmation')
    await screen.findByTestId('stub-confirmation')
    press('confirmation', 'onOpenScreen', 'lstb', undefined)
    await screen.findByTestId('stub-lstb')
    press('lstb', 'onSwitchTaxYear', 2024)
    await waitFor(() => expect(navigationRef.getCurrentRoute()?.params).toMatchObject({ year: '2024' }))
    expect(propsOf('lstb')).toMatchObject({ taxYear: 2024 })
  })

  it('the profile opens in its tab', async () => {
    renderRoute('Confirmation')
    await screen.findByTestId('stub-confirmation')
    press('confirmation', 'onOpenScreen', 'profil', undefined)
    await waitFor(() => expect(navigationRef.getCurrentRoute()?.name).toBe('Profile'))
    expect(navigationRef.getCurrentRoute()?.params).toEqual({ screen: 'ProfileHome' })
  })
})
