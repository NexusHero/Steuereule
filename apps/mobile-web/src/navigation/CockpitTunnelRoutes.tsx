import { useEffect } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { LstbScreen } from '../screens/lstb/LstbScreen'
import { PensionerScreen } from '../screens/pension/PensionerScreen'
import { CrossBorderScreen } from '../screens/cross-border/CrossBorderScreen'
import { CatalogScreen } from '../screens/catalog/CatalogScreen'
import { WorkdaysScreen } from '../screens/workdays/WorkdaysScreen'
import { deferredScreen } from './deferredScreen'
import { tileById, type TileDefinition } from '../screens/shared/tiles'
import { useShellState } from '../routing/ShellState'
import { RequiresAccount } from './RequiresAccount'
import { CockpitSheet } from './CockpitSheet'
import { useYearGuard } from './guards'
import type { CatalogEntryParam, CockpitStackParamList } from '../routing/routes'

const PlausibilityScreen = deferredScreen('PlausibilityScreen', async () => (await import('../screens/plausibility/PlausibilityScreen')).PlausibilityScreen)
const SubmissionScreen = deferredScreen('SubmissionScreen', async () => (await import('../screens/submission/SubmissionScreen')).SubmissionScreen)
const FilingTypeComparisonScreen = deferredScreen('FilingTypeComparisonScreen', async () => (await import('../screens/filing-type-comparison/FilingTypeComparisonScreen')).FilingTypeComparisonScreen)
const TaxClassComparisonScreen = deferredScreen('TaxClassComparisonScreen', async () => (await import('../screens/tax-class-comparison/TaxClassComparisonScreen')).TaxClassComparisonScreen)

const CATALOG_ENTRIES: readonly CatalogEntryParam[] = [
  'lebenslagen',
  'einkuenfte',
  'sonderausgaben',
  'alleinerziehend',
  'haushalt',
  'gesundheit',
  'vorauszahlungen',
  'steuerklassen',
]

type Props<T extends keyof CockpitStackParamList> = NativeStackScreenProps<CockpitStackParamList, T>

export function navigateToTileRoute(
  navigation: {
    readonly navigate: <RouteName extends keyof CockpitStackParamList>(
      screen: RouteName,
      params: CockpitStackParamList[RouteName],
    ) => void
  },
  year: number,
  tile: TileDefinition,
  revisit: boolean,
): void {
  const r = tile.route
  switch (r.screen) {
    case 'Lstb':
      navigation.navigate('Lstb', { year })
      return
    case 'CrossBorder':
      navigation.navigate('CrossBorder', { year })
      return
    case 'Pension':
      navigation.navigate('Pension', { year })
      return
    case 'Catalog':
      navigation.navigate('Catalog', revisit ? { year, entry: r.entry, revisit: true } : { year, entry: r.entry })
      return
    case 'Workdays':
      navigation.navigate('Workdays', { year })
      return
    case 'Capital':
      navigation.navigate('Capital', { year })
      return
    case 'Rental':
      navigation.navigate('Rental', { year })
      return
    case 'Children':
      navigation.navigate('Children', { year })
      return
    case 'Business':
      navigation.navigate('Business', { year, ...(r.person ? { person: r.person } : {}) })
      return
  }
}

export function LstbRoute({ navigation, route }: Props<'Lstb'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { setTaxYear } = useShellState()
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })

  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <LstbScreen
          taxYear={year}
          onSwitchTaxYear={(nextYear) => {
            setTaxYear(nextYear)
            navigation.setParams({ year: nextYear })
          }}
          onDone={home}
          onBack={home}
        />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function PensionRoute({ navigation, route }: Props<'Pension'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <PensionerScreen taxYear={year} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function CrossBorderRoute({ navigation, route }: Props<'CrossBorder'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <CrossBorderScreen taxYear={year} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function CatalogRoute({ navigation, route }: Props<'Catalog'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const rawEntry = route.params?.entry
  const validEntry = CATALOG_ENTRIES.includes(rawEntry) ? rawEntry : null

  useEffect(() => {
    if (year !== null && validEntry === null) {
      navigation.navigate('CockpitHome', undefined, { pop: true })
    }
  }, [year, validEntry, navigation])

  if (year === null || validEntry === null) return null
  const revisit = Boolean(route.params?.revisit)
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })

  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <CatalogScreen key={`${year}-${validEntry}`} taxYear={year} entry={validEntry} revisit={revisit} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function WorkdaysRoute({ navigation, route }: Props<'Workdays'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  const home = () => navigation.navigate('CockpitHome', undefined, { pop: true })
  return (
    <RequiresAccount>
      <CockpitSheet navigation={navigation}>
        <WorkdaysScreen taxYear={year} onDone={home} onBack={home} />
      </CockpitSheet>
    </RequiresAccount>
  )
}

export function PlausibilityRoute({ navigation, route }: Props<'Plausibility'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  return (
    <RequiresAccount>
      <PlausibilityScreen
        taxYear={year}
        onBack={() => navigation.navigate('CockpitHome', undefined, { pop: true })}
        onDone={() => navigation.navigate('FilingTypeComparison', { year })}
      />
    </RequiresAccount>
  )
}

export function FilingTypeComparisonRoute({ navigation, route }: Props<'FilingTypeComparison'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  return (
    <RequiresAccount>
      <FilingTypeComparisonScreen
        taxYear={year}
        onBack={() => navigation.navigate('Plausibility', { year }, { pop: true })}
        onDone={() => navigation.navigate('CockpitHome', undefined, { pop: true })}
        onOpenTaxClasses={() => navigation.navigate('TaxClassComparison', { year })}
      />
    </RequiresAccount>
  )
}

export function TaxClassComparisonRoute({ navigation, route }: Props<'TaxClassComparison'>) {
  const year = useYearGuard(route.params?.year, navigation)
  if (year === null) return null
  return (
    <RequiresAccount>
      <TaxClassComparisonScreen
        taxYear={year}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('CockpitHome', undefined, { pop: true }))}
        onAnswerTaxClasses={() => navigation.navigate('Catalog', { year, entry: 'steuerklassen' })}
      />
    </RequiresAccount>
  )
}

export function SubmissionRoute({ navigation, route }: Props<'Submission'>) {
  const year = useYearGuard(route.params?.year, navigation)
  const { onOpenPrintout } = useShellState()
  if (year === null) return null

  const goHome = () => {
    const hasHome = navigation.getState().routes.some((r) => r.name === 'CockpitHome')
    if (hasHome) navigation.navigate('CockpitHome', undefined, { pop: true })
    else navigation.replace('CockpitHome')
  }

  return (
    <RequiresAccount>
      <SubmissionScreen
        onOpenMasterData={() => navigation.navigate('CockpitMasterData', { year })}
        taxYear={year}
        onBack={goHome}
        onOpenTile={(tileId, revisit) => navigateToTileRoute(navigation, year, tileById(tileId), revisit)}
        onOpenPrintout={(targetYear) => onOpenPrintout?.(targetYear)}
        onOpenElsterHelp={(targetYear) => navigation.navigate('Business', { year: targetYear, page: 'elster' })}
      />
    </RequiresAccount>
  )
}
