import { useEffect } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { AssessmentScreen } from '../screens/assessment/AssessmentScreen'
import { PrepaymentScreen } from '../screens/prepayment/PrepaymentScreen'
import { YearPreviewScreen } from '../screens/preview/YearPreviewScreen'
import { CapitalScreen } from '../screens/capital/CapitalScreen'
import { RentalScreen } from '../screens/rental/RentalScreen'
import { ChildrenScreen } from '../screens/children/ChildrenScreen'
import { MasterDataScreen } from '../screens/master-data/MasterDataScreen'
import { LstbScreen } from '../screens/lstb/LstbScreen'
import { WorkdaysScreen } from '../screens/workdays/WorkdaysScreen'
import { CrossBorderScreen } from '../screens/cross-border/CrossBorderScreen'
import { PensionerScreen } from '../screens/pension/PensionerScreen'
import type { BusinessScreenProps } from '../screens/business/BusinessScreen'
import { isBusinessPage, parentPage } from '../screens/business/businessPages'
import { useQuery } from '@tanstack/react-query'
import { useBreakpoint } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../i18n/resources'
import { OfficialFormScreen } from '../screens/printout/OfficialFormScreen'
import type { Screen } from '@steuereule/core'
import { rememberReturnTo } from '../screens/funnel/sessionMemory'
import { useLinkControllerGet } from '@steuereule/api-client'
import { LoadingState, LoadFailedState } from '../screens/shared/ScreenState'
import { useShellState } from './ShellState'
import { RequiresAccount } from './RequiresAccount'
import { CockpitSheet } from './CockpitSheet'
import { useYearGuard } from './guards'
import { paymentReturnOf, type CockpitStackParamList, type PartnerAreaParam } from './routes'

const PARTNER_AREAS: readonly PartnerAreaParam[] = ['lstb', 'arbeitsweg', 'schweiz', 'rente']

type Props<T extends keyof CockpitStackParamList> = NativeStackScreenProps<CockpitStackParamList, T>

export function AssessmentRoute({ navigation, route }: Props<'Assessment'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <AssessmentScreen taxYear={year} onDone={home} onBack={home} />
    </RequiresAccount>
  )
}

export function PrepaymentRoute({ navigation, route }: Props<'Prepayments'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('CockpitHome', undefined, { pop: true }))
  return (
    <RequiresAccount>
      <PrepaymentScreen taxYear={year} onBack={back} />
    </RequiresAccount>
  )
}

export function YearPreviewRoute({ navigation, route }: Props<'YearPreview'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('CockpitHome', undefined, { pop: true }))
  return (
    <RequiresAccount>
      <YearPreviewScreen taxYear={year} onBack={back} />
    </RequiresAccount>
  )
}

export function CapitalRoute({ navigation, route }: Props<'Capital'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <CapitalScreen taxYear={year} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function RentalRoute({ navigation, route }: Props<'Rental'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <RentalScreen taxYear={year} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function ChildrenRoute({ navigation, route }: Props<'Children'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <ChildrenScreen taxYear={year} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function CockpitMasterDataRoute({ navigation, route }: Props<'CockpitMasterData'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { setPartner } = useShellState()
  if (year === null) return null
  return (
    <RequiresAccount>
      <MasterDataScreen
        taxYear={year}
        onBack={() => navigation.getState().routes.at(-2)?.name === 'Submission'
          ? navigation.goBack()
          : navigation.navigate('CockpitHome', undefined, { pop: true })}
        onRecordPartner={(area, name) => {
          setPartner({ area, name })
          navigation.navigate('Partner', { year, area })
        }}
        onOpenTaxClasses={() => navigation.navigate('TaxClassComparison', { year })}
      />
    </RequiresAccount>
  )
}

export function PartnerRoute({ navigation, route }: Props<'Partner'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { partner, setPartner, setTaxYear } = useShellState()
  const rawArea = route.params?.area
  const validArea = PARTNER_AREAS.includes(rawArea) ? rawArea : null
  const activePartner = partner && validArea !== null && partner.area === validArea ? partner : null
  // NM-12: after a reload or from a direct link the partner's name is not in memory; it is read from the
  // year's link instead of sending the user to the Stammdaten.
  const lookUp = year !== null && validArea !== null && activePartner === null
  const link = useLinkControllerGet(year ?? 0, { query: { enabled: lookUp, retry: false } })
  const stored = link.data?.data
  const recordable = stored?.filingType === 'zusammen' && stored.personBHasOwnAccount !== true
  const storedName = stored?.personB?.firstName?.trim() || 'deinem Partner'

  useEffect(() => {
    if (year === null || activePartner !== null) return
    if (validArea === null || (link.isSuccess && !recordable)) {
      navigation.replace('CockpitMasterData', { year })
      return
    }
    if (link.isSuccess && recordable) setPartner({ area: validArea, name: storedName })
  }, [year, activePartner, validArea, link.isSuccess, recordable, storedName, navigation, setPartner])

  if (year !== null && lookUp && link.isError) {
    return (
      <CockpitSheet navigation={navigation}>
        <LoadFailedState bp="s" error={link.error} onRetry={() => void link.refetch()} />
      </CockpitSheet>
    )
  }
  if (year === null || activePartner === null) return null
  const cameFromMasterData = navigation.getState().routes.some((r) => r.name === 'CockpitMasterData')
  const closePartner = () =>
    cameFromMasterData
      ? navigation.navigate('CockpitMasterData', { year }, { pop: true })
      : navigation.navigate('CockpitHome', undefined, { pop: true })

  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation} onClose={closePartner}>
        {activePartner.area === 'lstb' ? (
          <LstbScreen
            taxYear={year}
            partnerName={activePartner.name}
            onSwitchTaxYear={(nextYear) => {
              setTaxYear(nextYear)
              navigation.setParams({ year: nextYear })
            }}
            onDone={closePartner}
            onBack={closePartner}
          />
        ) : activePartner.area === 'rente' ? (
          <PensionerScreen taxYear={year} partnerName={activePartner.name} onDone={closePartner} onBack={closePartner} />
        ) : activePartner.area === 'schweiz' ? (
          <CrossBorderScreen taxYear={year} partnerName={activePartner.name} onDone={closePartner} onBack={closePartner} />
        ) : (
          <WorkdaysScreen taxYear={year} partnerName={activePartner.name} onDone={closePartner} onBack={closePartner} />
        )}
      </CockpitSheet>
    </RequiresAccount>
  )
}

type FormNavigation = Props<'OfficialForm'>['navigation']

/** Opens where a field of the official form is entered: its mask, or for Person B the partner area. */
function openMaskFor(navigation: FormNavigation, screen: Screen, person: 'A' | 'B', year: number, field?: string): void {
  const partnerArea: PartnerAreaParam | null =
    person !== 'B' ? null : screen === 'lstb' ? 'lstb' : screen === 'commute' ? 'arbeitsweg' : screen === 'chLohnausweis' ? 'schweiz' : screen === 'rente' ? 'rente' : null
  if (partnerArea) return navigation.navigate('Partner', { year, area: partnerArea })
  switch (screen) {
    case 'lstb':
      return navigation.navigate('Lstb', { year })
    case 'commute':
      return navigation.navigate('Workdays', { year })
    case 'chLohnausweis':
      return navigation.navigate('CrossBorder', { year })
    case 'rente':
      return navigation.navigate('Pension', { year })
    case 'kapital':
      return navigation.navigate('Capital', { year })
    case 'vermietung':
      return navigation.navigate('Rental', { year })
    case 'kind':
      return navigation.navigate('Children', { year })
    case 'stammdaten':
    case 'profil':
    case 'kopplung':
      return navigation.navigate('CockpitMasterData', { year })
    case 'interview':
      if (person === 'A' && field === 'fortbildung-kosten') return navigation.navigate('Strom', { year, step: 'fortbildung' })
      return navigation.navigate('Interview', { year })
    case 'assessment':
      return navigation.navigate('Assessment', { year })
  }
}

export function OfficialFormRoute({ navigation, route }: Props<'OfficialForm'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const back = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('CockpitHome', undefined, { pop: true }))
  return (
    <RequiresAccount>
      <OfficialFormScreen
        taxYear={year}
        initialForm={route.params?.form}
        onBack={back}
        onInspectField={(screen, field, person) => openMaskFor(navigation, screen, person ?? 'A', year, field)}
      />
    </RequiresAccount>
  )
}

export function BusinessRoute({ navigation, route }: Props<'Business'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { onLogin, onRegister } = useShellState()
  // WEB-44: a request that answers ACCOUNT_REQUIRED offers the sign-in, and comes back to this page after it.
  const backHere = () => {
    if (typeof window !== 'undefined') rememberReturnTo(`${window.location.pathname}${window.location.search}`)
  }
  if (year === null) return null
  const person = route.params?.person === 'B' ? 'B' : 'A'
  // ADR-0101 §22: which business of the person; the first unless the link names another.
  const business = Number.isSafeInteger(Number(route.params?.betrieb)) && Number(route.params?.betrieb) > 1 ? Number(route.params?.betrieb) : 1
  const page = route.params?.page
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  const own: { person?: 'B'; betrieb?: string } = { ...(person === 'B' ? { person: 'B' as const } : {}), ...(business > 1 ? { betrieb: String(business) } : {}) }
  return (
    <RequiresAccount>
      <BusinessScreen
        taxYear={year}
        person={person}
        business={business}
        page={page}
        payment={paymentReturnOf(route.params)}
        account={{
          onSignIn: () => {
            backHere()
            onLogin()
          },
          onCreateAccount: () => {
            backHere()
            onRegister()
          },
        }}
        onOpenPage={(next) => navigation.navigate('Business', { year, ...(next ? { page: next } : {}), ...own })}
        onBack={() => {
          if (!page) return home()
          const parent = isBusinessPage(page) ? parentPage(page) : undefined
          navigation.navigate('Business', { year, ...(parent ? { page: parent } : {}), ...own }, { pop: true })
        }}
        onChangePerson={(next) => navigation.navigate('Business', { year, ...(next === 'B' ? { person: next } : {}) })}
        onChangeBusiness={(next) => navigation.navigate('Business', { year, ...(person === 'B' ? { person } : {}), ...(next > 1 ? { betrieb: String(next) } : {}) })}
      />
    </RequiresAccount>
  )
}

// Keep the business book and its specialist screens out of the initial web bundle.
// An interrupted download can be retried without reloading the application.
function BusinessScreen(props: BusinessScreenProps) {
  const bp = useBreakpoint()
  const { t } = useTranslation(APP_NS)
  const screen = useQuery({
    queryKey: ['screen', 'business'],
    queryFn: async () => (await import('../screens/business/BusinessScreen')).BusinessScreen,
    staleTime: Infinity,
  })
  if (screen.isError) return <LoadFailedState bp={bp} error={screen.error} onRetry={() => void screen.refetch()} />
  if (!screen.data) return <LoadingState bp={bp} label={t('shared.loadingScreen')} />
  const Loaded = screen.data
  return <Loaded {...props} />
}
