import { useAppearance } from '../../lib/appearance'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { ActivityIndicator, Pressable, View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme, type Breakpoint } from '@steuereule/ui'
import type { Answers, FilingObligationFacts } from '@steuereule/core'
import { DeadlinesBanner } from '../deadlines/DeadlinesBanner'
import { APP_NS } from '../../i18n/resources'
import { isRunningTaxYear } from '../../config/taxYear'
import { OwlMark } from '../../marks/OwlMark'
import { CockpitYear } from './CockpitYear'
import { makeStyles } from './CockpitScreen.styles'
import type { Progress } from './cockpitTypes'

export function Appbar({ bp, year, onYearChange, isRefreshing, joined = false }: { bp: Breakpoint; readonly joined?: boolean; readonly year: number; readonly onYearChange: (selectedYear: number) => void; readonly isRefreshing: boolean }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t, bp)
  const { setPreference } = useAppearance()
  const dark = t.mode === 'dark'
  const color = joined ? t.color.nachtText : t.color.tinte
  return (
    <View style={[styles.appbar, joined && styles.joinedHeader]}>
      <View style={styles.appbarTitleReihe}>
        {bp === 's' && !joined ? <OwlMark variant="tinte" size={36} /> : null}
        <Text style={[styles.appbarTitle, { color }]} accessibilityRole="header" accessibilityLabel={tr('tabs.cockpit')}>
          {bp === 'l' ? tr('tabs.cockpit') : tr('brand.steuer') + tr('brand.eule')}
        </Text>
        {isRefreshing ? <ActivityIndicator size="small" color={color} accessibilityLabel={tr('cockpit.refreshing')} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.s1 }}>
        <CockpitYear joined={joined} year={year} onChange={onYearChange} />
        <Pressable accessibilityRole="button" testID="cockpit-theme"
          accessibilityLabel={tr(dark ? 'cockpit.reading.light' : 'cockpit.reading.dark')}
          onPress={() => setPreference(dark ? 'light' : 'dark')}
          style={{ minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
          <StrokeIcon name={dark ? 'sun' : 'moon'} size={20} color={color} />
        </Pressable>
      </View>
    </View>
  )
}

/** The notices about the year itself: the running year's prepare mode (K2) and the deadline (H5). */
export function YearNotices({ year, answers, facts, assessed, filed, showFiledMarker }: { readonly filed?: boolean; readonly showFiledMarker?: boolean; readonly assessed?: boolean; readonly year: number; readonly answers: Answers | null; readonly facts?: FilingObligationFacts }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  return (
    <>
      {!filed && isRunningTaxYear(year) ? (
        <View style={styles.runningYearNotice} testID="cockpit-laufendes-jahr">
          <Text style={styles.runningYearText}>{tr('cockpit.laufendesJahr', { jahr: year, abgabeAb: year + 1 })}</Text>
        </View>
      ) : null}
      {assessed ? (
        <Text style={styles.runningYearText} testID="cockpit-bescheid-stand">{tr('cockpit.bescheidStand', { jahr: year })}</Text>
      ) : filed ? (
        showFiledMarker ? <Text style={styles.runningYearText} testID="cockpit-eingereicht-stand">{tr('cockpit.eingereichtStand', { jahr: year })}</Text> : null
      ) : <DeadlinesBanner taxYear={year} answers={answers} {...(facts ? { facts } : {})} />}
    </>
  )
}

/** „3 von 6 Schritten erledigt“ with one segment per step: where the user stands, in one line. */
export function ProgressLine({ progress }: { readonly progress: Progress | null }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  if (progress === null || progress.total === 0) return null
  const label = tr('cockpit.fortschritt', { erledigt: progress.done, count: progress.total })
  return (
    <View
      style={styles.progress}
      accessibilityRole="progressbar"
      // A progress bar without a name is announced as a bare number (WCAG 4.1.2): it carries the sentence itself.
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: progress.total, now: progress.done }}
      testID="cockpit-fortschritt"
    >
      <View style={styles.progressBar}>
        {Array.from({ length: progress.total }, (_, index) => (
          <View key={index} style={index < progress.done ? styles.progressSegmentDone : styles.progressSegment} />
        ))}
      </View>
      <Text style={styles.progressText} testID="cockpit-fortschritt-text">
        {label}
      </Text>
    </View>
  )
}
