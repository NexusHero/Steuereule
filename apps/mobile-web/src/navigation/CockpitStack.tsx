import { useIsFocused } from '@react-navigation/native'
import { useEffect, useState } from 'react'
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack'
import { useInterviewControllerGetInterview } from '@steuereule/api-client'
import { CockpitScreen } from '../screens/cockpit/CockpitScreen'
import { useAccountSession } from '../auth/useAccountSession'
import { deferredScreen } from './deferredScreen'
import { slugOf } from '../screens/shared/stromPlan'
import { AccountWallScreen, pathFromAnswers } from '../screens/funnel/KontoWandScreen'
import { rememberReturnTo } from '../routing/sessionMemory'
import { readPendingVerification } from '../auth/pendingVerification'
import { useShellState } from '../routing/ShellState'
import { RequiresAccount } from './RequiresAccount'
import { useYearGuard } from './guards'
import { guardedSheetRoute, guardedStackRoute } from './guardedRoute'
import {
  CatalogRoute,
  CrossBorderRoute,
  FilingTypeComparisonRoute,
  TaxClassComparisonRoute,
  LstbRoute,
  PensionRoute,
  PlausibilityRoute,
  SubmissionRoute,
  WorkdaysRoute,
  navigateToTileRoute,
} from './CockpitTunnelRoutes'
import {
  AssessmentRoute,
  PrepaymentRoute,
  YearPreviewRoute,
  BusinessRoute,
  CapitalRoute,
  ChildrenRoute,
  CockpitMasterDataRoute,
  OfficialFormRoute,
  PartnerRoute,
  RentalRoute,
} from './CockpitDetailRoutes'
import { ConfirmationRoute } from './routes/ConfirmationRoute'
import { PrintoutRoute } from './routes/PrintoutRoute'
import type { CockpitStackParamList } from '../routing/routes'

const InterviewScreen = deferredScreen('InterviewScreen', async () => (await import('../screens/interview/InterviewScreen')).InterviewScreen)
const StromScreen = deferredScreen('StromScreen', async () => (await import('../screens/strom/StromScreen')).StromScreen)

const Stack = createNativeStackNavigator<CockpitStackParamList>()

type Props<T extends keyof CockpitStackParamList> = NativeStackScreenProps<CockpitStackParamList, T>

function CockpitHomeRoute({ navigation }: Props<'CockpitHome'>) {
  const { taxYear, setTaxYear, setFunnelPath, setPendingPath, setPartner, consumeStartInterview, onOpenConfirmation, switchToTab } =
    useShellState()
  const { state: sessionState } = useAccountSession()
  const focused = useIsFocused()
  const [redirecting, setRedirecting] = useState(() => consumeStartInterview())

  useEffect(() => {
    if (!redirecting) return
    setRedirecting(false)
    navigation.navigate('Strom', { year: taxYear, step: 'basis' })
  }, [redirecting, navigation, taxYear])

  if (redirecting) return null

  return (
    <CockpitScreen
      previewActive={focused}
      key={taxYear}
      taxYear={taxYear}
      isSignedIn={sessionState.status === 'signed-in'}
      sessionPending={sessionState.status === 'loading'}
      onYearChange={setTaxYear}
      onOpenInterview={() => navigation.navigate('Strom', { year: taxYear, step: 'basis' })}
      onOpenStrom={(step) => navigation.navigate('Strom', { year: taxYear, step: slugOf(step) })}
      onOpenAssessment={() => navigation.navigate('Assessment', { year: taxYear })}
      onOpenPrepayments={(year) => navigation.navigate('Prepayments', { year })}
      onOpenYearPreview={(year) => navigation.navigate('YearPreview', { year })}
      onOpenCapital={() => navigation.navigate('Capital', { year: taxYear })}
      onOpenRental={() => navigation.navigate('Rental', { year: taxYear })}
      onOpenKinder={() => navigation.navigate('Children', { year: taxYear })}
      onOpenOfficialForm={(year) => navigation.navigate('OfficialForm', { year })}
      onOpenMasterData={() => navigation.navigate('CockpitMasterData', { year: taxYear })}
      onOpenOwl={() => switchToTab('Owl')}
      onOpenReceipts={() => switchToTab('Receipts')}
      onOpenSubmission={(year) => navigation.navigate('Submission', { year })}
      onOpenElsterHelp={(year) => navigation.navigate('Business', { year, page: 'elster' })}
      onOpenTile={(tile, revisit) => navigateToTileRoute(navigation, taxYear, tile, revisit)}
      onOpenPartner={(area, name) => {
        setPartner({ area, name })
        navigation.navigate('Partner', { year: taxYear, area })
      }}
      onContinuePath={(path) => {
        setFunnelPath(path)
        setPendingPath(path)
      }}
      {...(onOpenConfirmation ? { onOpenConfirmation } : {})}
    />
  )
}

function InterviewRoute({ navigation, route }: Props<'Interview'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { setFunnelPath, setPendingPath, setTaxYear } = useShellState()
  if (year === null) return null

  return (
    <InterviewScreen
      key={year}
      taxYear={year}
      onChangeYear={(nextYear) => {
        // The route param is the source of truth (useYearGuard), so both move together.
        setTaxYear(nextYear)
        navigation.setParams({ year: nextYear })
      }}
      onDone={(answers) => {
        const path = pathFromAnswers(answers)
        // The finished interview leaves the history before the next mask opens: Back from that mask
        // then leads to the cockpit, not into the interview that forwards again (#450 Teil 4).
        if (navigation.canGoBack()) navigation.pop()
        setFunnelPath(path)
        setPendingPath(path)
      }}
    />
  )
}

function StromRoute({ navigation, route }: Props<'Strom'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { setFunnelPath, setPendingPath, guestTopics, setGuestTopics } = useShellState()
  const { state: sessionState } = useAccountSession()
  if (year === null || sessionState.status === 'loading') return null
  const correctingForm = route.params?.from === 'formular' && route.params.step === 'fortbildung' && navigation.canGoBack() &&
    ['OfficialForm', 'Printout'].includes(navigation.getState().routes.at(-2)?.name ?? '')
  const screen = (
    <StromScreen
      key={year}
      taxYear={year}
      correctingForm={correctingForm}
      slug={route.params?.step}
      isSignedIn={sessionState.status === 'signed-in'}
      onGo={(step) => correctingForm ? navigation.goBack() : navigation.navigate('Strom', { year, step: slugOf(step) })}
      onExit={() => correctingForm ? navigation.goBack() : navigation.navigate('CockpitHome', undefined, { pop: true })}
      onOpenSubmission={() => navigation.navigate('Submission', { year })}
      onAnswerTaxClasses={() => navigation.navigate('Catalog', { year, entry: 'steuerklassen' })}
      onOpenIncome={topic => {
        if (topic === 'kapital') navigation.navigate('Capital', { year })
        else navigation.navigate('Rental', { year })
      }}
      initialGuestTopics={guestTopics}
      onGuestBasisDone={(path, topics) => {
        setGuestTopics(topics ?? [])
        navigation.navigate('CockpitHome', undefined, { pop: true })
        if (path !== null) setFunnelPath(path)
        setPendingPath(path)
      }}
    />
  )
  // NM-05: „Später weiter“ and the browser's back wait for the mask's pending saves (the stack's guardedStackRoute).
  // Only the basis page is open to guests; every other step needs an account (as the masks do).
  return route.params?.step === 'basis' ? screen : <RequiresAccount>{screen}</RequiresAccount>
}

function AccountWallRoute({ navigation, route }: Props<'AccountWall'>) {
  const { funnelPath, taxYear, onRegister, onLogin, guestTopics } = useShellState()
  const topic = route.params?.topic
  const direct = topic === 'kapital' || topic === 'vermietung' ? topic : null
  function proceed(go: () => void) {
    // RequiresAccount already recorded the exact tile. Keep it ahead of a prior basis selection.
    if (!direct && guestTopics?.length) rememberReturnTo(`/app/steuerjahr/${taxYear}/katalog/einkuenfte`)
    go()
  }
  const answers = useInterviewControllerGetInterview(taxYear).data?.data.answers as Record<string, string> | undefined
  return (
    <AccountWallScreen
      taxYear={taxYear}
      path={answers?.job ? pathFromAnswers(answers) : direct ? 'angestellte' : funnelPath}
      job={answers?.job}
      household={answers}
      germanJob={answers?.['de-job']}
      topics={direct ? [direct] : guestTopics}
      onEdit={() => {
        rememberReturnTo(null)
        navigation.replace('Strom', { year: taxYear, step: 'basis' })
      }}
      onRegister={() => proceed(onRegister)}
      onLogin={() => proceed(onLogin)}
      onLater={() => {
        rememberReturnTo(null)
        navigation.navigate('CockpitHome', undefined, { pop: true })
      }}
      pendingVerificationEmail={readPendingVerification()}
    />
  )
}

export function CockpitStack() {
  return (
    <Stack.Navigator initialRouteName="CockpitHome" screenOptions={{ headerShown: false }} screenLayout={guardedStackRoute}>
      <Stack.Screen name="CockpitHome" component={CockpitHomeRoute} />
      <Stack.Screen name="Interview" component={InterviewRoute} />
      <Stack.Screen name="Strom" component={StromRoute} getId={({ params }) => `${params.year}-${params.step}`} />
      <Stack.Screen name="AccountWall" component={AccountWallRoute} />
      <Stack.Screen name="Submission" component={SubmissionRoute} />
      <Stack.Screen name="Plausibility" component={PlausibilityRoute} />
      <Stack.Screen name="FilingTypeComparison" component={FilingTypeComparisonRoute} />
      <Stack.Screen name="TaxClassComparison" component={TaxClassComparisonRoute} />
      <Stack.Screen name="Assessment" component={AssessmentRoute} />
      <Stack.Screen name="Prepayments" component={PrepaymentRoute} />
      <Stack.Screen name="YearPreview" component={YearPreviewRoute} />
      <Stack.Screen name="CockpitMasterData" component={CockpitMasterDataRoute} />
      <Stack.Screen name="OfficialForm" component={OfficialFormRoute} />
      <Stack.Screen name="Business" component={BusinessRoute} getId={({ params }) => `${params.year}-${params.page ?? ''}-${params.person ?? 'A'}`} />
      <Stack.Screen name="Printout" component={PrintoutRoute} />
      <Stack.Screen name="Confirmation" component={ConfirmationRoute} />
      <Stack.Group screenOptions={{ presentation: 'transparentModal', animation: 'slide_from_bottom' }} screenLayout={guardedSheetRoute}>
        <Stack.Screen name="Lstb" component={LstbRoute} />
        <Stack.Screen name="Pension" component={PensionRoute} />
        <Stack.Screen name="CrossBorder" component={CrossBorderRoute} />
        <Stack.Screen name="Catalog" component={CatalogRoute} getId={({ params }) => `${params.year}-${params.entry}`} />
        <Stack.Screen name="Workdays" component={WorkdaysRoute} />
        <Stack.Screen name="Capital" component={CapitalRoute} />
        <Stack.Screen name="Rental" component={RentalRoute} />
        <Stack.Screen name="Children" component={ChildrenRoute} />
        <Stack.Screen name="Partner" component={PartnerRoute} />
      </Stack.Group>
    </Stack.Navigator>
  )
}
