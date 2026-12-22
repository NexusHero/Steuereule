import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { NavigationHelpers } from '@react-navigation/native'
import type { Notice } from '@steuereule/core'
import { defaultTaxYear, selectableTaxYears, useTaxYearClock } from '../config/taxYear'
import type { FunnelPath, GuestTopic } from '../screens/funnel/KontoWandScreen'
import { rememberTaxYear, rememberedTaxYear } from '../screens/funnel/sessionMemory'
import {
  hasConfirmedAllNotices,
  recordNoticeConfirmations,
  useOptionalSubmissionGate,
  type ConfirmedNoticesByYear,
  type NoticeKind,
} from './SubmissionGateContext'
import type { AppTabParamList, CockpitStackParamList, PartnerAreaParam } from './routes'

export interface PartnerTarget {
  readonly area: PartnerAreaParam
  readonly name: string
}

export interface ShellStateValue {
  readonly taxYear: number
  readonly setTaxYear: (year: number) => void
  readonly guestTopics: readonly GuestTopic[]
  readonly setGuestTopics: (topics: readonly GuestTopic[]) => void
  readonly funnelPath: FunnelPath
  readonly setFunnelPath: (path: FunnelPath) => void
  readonly pendingPath: FunnelPath | null
  readonly setPendingPath: (path: FunnelPath | null) => void
  readonly partner: PartnerTarget | null
  readonly setPartner: (partner: PartnerTarget | null) => void
  readonly confirmNotices: (year: number, kinds: readonly NoticeKind[]) => void
  readonly areNoticesConfirmed: (year: number, notices: readonly Notice[]) => boolean
  readonly focusedTab: keyof AppTabParamList
  readonly setFocusedTab: (tab: keyof AppTabParamList, filter?: 'unassigned' | 'upload') => void
  readonly registerTabNavigator: (nav: NavigationHelpers<AppTabParamList> | null) => void
  readonly switchToTab: (tab: keyof AppTabParamList, filter?: 'unassigned' | 'upload') => void
  readonly openCockpitScreen: <RouteName extends keyof CockpitStackParamList>(
    screen: RouteName,
    ...args: CockpitStackParamList[RouteName] extends undefined ? [] : [params: CockpitStackParamList[RouteName]]
  ) => void
  readonly consumeStartInterview: () => boolean
  readonly onRegister: () => void
  readonly onLogin: () => void
  readonly onSignedOut: () => void
  readonly onOpenPrintout: ((year: number) => void) | undefined
  readonly onOpenConfirmation: ((year: number) => void) | undefined
}

const NO_TOPICS: readonly GuestTopic[] = []
const ShellStateContext = createContext<ShellStateValue | null>(null)

export interface ShellStateProviderProps {
  readonly startInInterview?: boolean
  readonly onRegister: () => void
  readonly onLogin: () => void
  readonly onSignedOut: () => void
  readonly onOpenPrintout?: (year: number) => void
  readonly onOpenConfirmation?: (year: number) => void
  readonly children: ReactNode
}

export function ShellStateProvider({
  startInInterview = false,
  onRegister,
  onLogin,
  onSignedOut,
  onOpenPrintout,
  onOpenConfirmation,
  children,
}: ShellStateProviderProps) {
  // K2: start in the last completed year. Only `setTaxYear` writes the memory, i.e. only a year the
  // user picked (pill, deep link, "Anderes Jahr") is honoured — the default itself is never stored.
  const [taxYear, setTaxYearState] = useState(() => rememberedTaxYear(defaultTaxYear(), selectableTaxYears()))
  // OPS-16: the server's clock can answer after the first render (or move on at New Year). Until the user
  // picks a year, the start year follows it; a picked year stays.
  const runningYear = useTaxYearClock()
  const pickedRef = useRef(false)
  useEffect(() => {
    if (!pickedRef.current) setTaxYearState(rememberedTaxYear(defaultTaxYear(), selectableTaxYears()))
  }, [runningYear])
  const [selection, setSelection] = useState<{ year: number; topics: readonly GuestTopic[] } | null>(null)
  const guestTopics = selection !== null && selection.year === taxYear ? selection.topics : NO_TOPICS
  const setGuestTopics = useCallback((topics: readonly GuestTopic[]) => setSelection({ year: taxYear, topics }), [taxYear])
  const [funnelPath, setFunnelPath] = useState<FunnelPath>('angestellte')
  const [pendingPath, setPendingPath] = useState<FunnelPath | null>(null)
  // ADR-0054: Person A records a partner's figures (no own account) without putting the name in the URL.
  const [partner, setPartner] = useState<PartnerTarget | null>(null)
  const [focusedTab, setFocusedTab] = useState<keyof AppTabParamList>('Cockpit')
  const [fallbackConfirmed, setFallbackConfirmed] = useState<ConfirmedNoticesByYear>({})
  const submissionGate = useOptionalSubmissionGate()
  const startInterviewPendingRef = useRef(startInInterview)
  const tabNavRef = useRef<NavigationHelpers<AppTabParamList> | null>(null)

  const confirmNotices = useCallback(
    (year: number, kinds: readonly NoticeKind[]) => {
      if (submissionGate !== null) {
        submissionGate.confirmNotices(year, kinds)
      } else {
        setFallbackConfirmed((prev) => recordNoticeConfirmations(prev, year, kinds))
      }
    },
    [submissionGate],
  )

  const areNoticesConfirmed = useCallback(
    (year: number, notices: readonly Notice[]) => {
      if (submissionGate !== null) return submissionGate.areNoticesConfirmed(year, notices)
      return hasConfirmedAllNotices(fallbackConfirmed, year, notices)
    },
    [submissionGate, fallbackConfirmed],
  )

  const handleSignedOut = useCallback(() => {
    setFallbackConfirmed({})
    submissionGate?.resetSubmissionGate()
    onSignedOut()
  }, [submissionGate, onSignedOut])

  const setTaxYear = useCallback((year: number) => {
    pickedRef.current = true
    rememberTaxYear(year)
    setTaxYearState(year)
  }, [])

  const registerTabNavigator = useCallback((nav: NavigationHelpers<AppTabParamList> | null) => {
    tabNavRef.current = nav
  }, [])

  const switchToTab = useCallback((tab: keyof AppTabParamList, filter?: 'unassigned' | 'upload') => {
    if (tab === 'Receipts') tabNavRef.current?.navigate('Receipts', { unassigned: filter === 'unassigned', ...(filter === 'upload' && { upload: true }) })
    else tabNavRef.current?.navigate(tab as never)
  }, [])

  const openCockpitScreen = useCallback<ShellStateValue['openCockpitScreen']>((screen, ...args) => {
    const params = args[0]
    tabNavRef.current?.navigate('Cockpit', (params === undefined ? { screen } : { screen, params }) as never)
  }, [])

  const consumeStartInterview = useCallback(() => {
    if (!startInterviewPendingRef.current) return false
    startInterviewPendingRef.current = false
    return true
  }, [])

  const value = useMemo<ShellStateValue>(
    () => ({
      taxYear,
      setTaxYear,
      guestTopics,
      funnelPath,
      setFunnelPath,
      setGuestTopics,
      pendingPath,
      setPendingPath,
      partner,
      setPartner,
      confirmNotices,
      areNoticesConfirmed,
      focusedTab,
      setFocusedTab,
      registerTabNavigator,
      switchToTab,
      openCockpitScreen,
      consumeStartInterview,
      onRegister,
      onLogin,
      onSignedOut: handleSignedOut,
      onOpenPrintout,
      onOpenConfirmation,
    }),
    [
      taxYear,
      setTaxYear,
      guestTopics,
      setGuestTopics,
      funnelPath,
      pendingPath,
      partner,
      confirmNotices,
      areNoticesConfirmed,
      focusedTab,
      registerTabNavigator,
      switchToTab,
      openCockpitScreen,
      consumeStartInterview,
      onRegister,
      onLogin,
      handleSignedOut,
      onOpenPrintout,
      onOpenConfirmation,
    ],
  )

  return <ShellStateContext.Provider value={value}>{children}</ShellStateContext.Provider>
}

/** The shell's open tax year, or null outside the shell (a screen rendered on its own, in a test). */
export function useOptionalShellTaxYear(): number | null {
  return useContext(ShellStateContext)?.taxYear ?? null
}

/** Opens another tax year for the whole app, or null outside the shell (a screen rendered on its own, in a test). */
export function useOptionalSetTaxYear(): ((year: number) => void) | null {
  return useContext(ShellStateContext)?.setTaxYear ?? null
}

/** Switches the bottom tab, or does nothing outside the shell (a screen rendered on its own, in a test). */
export function useOptionalSwitchToTab(): ((tab: keyof AppTabParamList, filter?: 'unassigned' | 'upload') => void) | null {
  return useContext(ShellStateContext)?.switchToTab ?? null
}

export function useShellState(): ShellStateValue {
  const ctx = useContext(ShellStateContext)
  if (ctx === null) {
    throw new Error('useShellState() must be used inside <ShellStateProvider>.')
  }
  return ctx
}
