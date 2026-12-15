import type { ReactNode } from 'react'
import { ScrollView, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useBreakpoint, useTheme, type UiTheme } from '@steuereule/ui'
import { useYearHistoryControllerGet, type YearHistoryResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { LoadFailedState, LoadingState } from '../shared/ScreenState'
import { classifyApiFailure } from '../../net/apiFailure'
import { historyStyles } from './historyStyles'
import { AccountWallCard } from '../shared/AccountWallCard'

export interface HistoryGateProps {
  readonly isGuest: boolean
  readonly onRegister?: (() => void) | undefined
  readonly onLogin?: (() => void) | undefined
  /** The screen for the loaded history; the tab, the year page and the development share one request. */
  readonly children: (data: YearHistoryResponseDto) => ReactNode
}

/** `GET /v1/verlauf` once for the tab and its pages, with the honest states: guest, loading, error. */
export function HistoryGate({ isGuest, onRegister, onLogin, children }: HistoryGateProps) {
  const bp = useBreakpoint()
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const query = useYearHistoryControllerGet({ query: { enabled: !isGuest, refetchOnMount: 'always' } })

  if (isGuest) return <GuestState onRegister={onRegister} onLogin={onLogin} />
  if (query.isPending) return <LoadingState bp={bp} label={tr('verlauf.laden')} />
  if (query.isError) {
    // A guest's 401 (ACCOUNT_REQUIRED) is the guest state; a lapsed session is handled centrally (WEB-24).
    if (classifyApiFailure(query.error).kind === 'account-required') return <GuestState onRegister={onRegister} onLogin={onLogin} />
    return <LoadFailedState bp={bp} error={query.error} onRetry={() => void query.refetch()} testID="verlauf-fehler" />
  }
  return <>
    {query.isFetching ? <Text style={{ color: t.color.tinte }} accessibilityLiveRegion="polite" testID="verlauf-aktualisierung">{tr('verlauf.aktualisierung')}</Text> : null}
    {children(query.data.data)}
  </>
}

function GuestState({ onRegister, onLogin }: { readonly onRegister?: (() => void) | undefined; readonly onLogin?: (() => void) | undefined }) {
  const bp = useBreakpoint()
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  return (
    <ScrollView contentContainerStyle={bp === 's' ? s.screen : s.wideScreen} testID="screen-container">
      <HistoryHeader />
      <AccountWallCard title={tr('verlauf.gast.titel')} body={tr('verlauf.gast.text')} testID="verlauf-gast">
          {onRegister ? (
            <Button onPress={onRegister} testID="verlauf-gast-registrieren">
              {tr('verlauf.gast.registrieren')}
            </Button>
          ) : null}
          {onLogin ? (
            <Button variant="ghost" onPress={onLogin} testID="verlauf-gast-anmelden">
              {tr('verlauf.gast.anmelden')}
            </Button>
          ) : null}
      </AccountWallCard>
    </ScrollView>
  )
}

/** „Alle Steuerjahre · 2021–2026“ over „Verlauf“, as the tab's title. */
export function HistoryHeader({ range }: { readonly range?: string | undefined }) {
  const t = useTheme()
  const s = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  return (
    <View style={s.header}>
      <Text style={s.eyebrow}>{range ? tr('verlauf.eyebrowZeitraum', { zeitraum: range }) : tr('verlauf.eyebrow')}</Text>
      <Text style={s.title} accessibilityRole="header" testID="verlauf-titel">
        {tr('verlauf.titel')}
      </Text>
    </View>
  )
}

/** The screen frame the Verlauf's pages share: the overview layout of the cockpit. */
export function historyScreenStyles(t: UiTheme) {
  const screen: ViewStyle = { ...t.layout.overview.narrow, gap: t.space.s4, paddingBottom: t.space.s7 }
  const wideScreen: ViewStyle = { ...t.layout.overview.wide, gap: t.space.s4, paddingBottom: t.space.s7 }
  const title: TextStyle = { ...t.type.title, color: t.color.tinte }
  return { screen, wideScreen, title }
}

function makeStyles(t: UiTheme) {
  const base = historyStyles(t)
  const header: ViewStyle = { gap: 2 }
  const buttonRow: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s2 }
  return { ...base, ...historyScreenStyles(t), header, buttonRow }
}
