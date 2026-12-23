import { ScrollView, View, Text, type ViewStyle, type TextStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme, useBreakpoint, type UiTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { runningTaxYear } from '../../config/taxYear'
import { LoadingState, LoadFailedState } from '../shared/ScreenState'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { usePlausibility } from '../../documents/usePlausibility'
import { MissingForPrintout } from '../shared/MissingForPrintout'
import { useBlockingConflictHaptic } from './useBlockingConflictHaptic'
import { PrefillDeviations } from './PrefillDeviations'

export interface PlausibilityScreenProps {
  readonly onBack?: () => void
  readonly onDone?: () => void
  readonly taxYear?: number
}

export function PlausibilityScreen({ onBack, onDone, taxYear = runningTaxYear() }: PlausibilityScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const plausibility = usePlausibility(taxYear)
  const hasBlockingConflict = plausibility.status === 'ready' && plausibility.conflicts.length > 0
  useBlockingConflictHaptic(taxYear, hasBlockingConflict)

  if (plausibility.status === 'loading') {
    return <LoadingState bp={bp} label={tr('plausibilitaet.loading')} />
  }
  if (plausibility.status === 'error') {
    return <LoadFailedState bp={bp} error={plausibility.error} onRetry={plausibility.retry} />
  }

  const { conflicts, notices, missingForPrintout, missingPrintoutFields, printoutHints } = plausibility
  const allClear = conflicts.length === 0 && missingForPrintout === 0

  return (
    <ScrollView contentContainerStyle={bp === 's' ? styles.screen : styles.wideScreen} testID="screen-container">
      <View style={styles.headerRow}>
        {onBack ? <BackButton accessibilityLabel={tr('plausibilitaet.back')} onPress={onBack} /> : <BackButtonSpacer />}
      </View>

      <Text style={styles.heading}>{tr('plausibilitaet.heading')}</Text>

      <Text style={styles.werktageNote}>{tr('plausibilitaet.werktageNote')}</Text>

      {allClear ? (
        <Text style={styles.einreichbar}>{tr('plausibilitaet.einreichbar')}</Text>
      ) : (
        <Text style={styles.nichtEinreichbar}>{tr('plausibilitaet.nichtEinreichbar')}</Text>
      )}
      {missingForPrintout !== null && missingForPrintout > 0 ? (
        <MissingForPrintout count={missingForPrintout} fields={missingPrintoutFields} style={styles.nichtEinreichbar} />
      ) : null}
      {missingForPrintout === null ? <Text style={styles.nichtEinreichbar}>{tr('plausibilitaet.stammdatenUnbekannt')}</Text> : null}
      {printoutHints.includes('iban') ? <Text style={styles.hinweisItem}>{tr('plausibilitaet.ibanHinweis')}</Text> : null}

      {conflicts.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockHeading}>{tr('plausibilitaet.widersprueche')}</Text>
          {conflicts.map((w, i) => (
            <Text key={i} style={styles.widerspruchItem}>
              {tr(`plausibilitaet.widerspruch.${w.kind}`, { defaultValue: w.kind })}
            </Text>
          ))}
        </View>
      ) : null}

      {notices.length > 0 ? (
        <View style={styles.block}>
          <Text style={styles.blockHeading}>{tr('plausibilitaet.hinweise')}</Text>
          {notices.map((h, i) => (
            <Text key={i} style={styles.hinweisItem}>
              {tr(`plausibilitaet.hinweis.${h.kind}`, { defaultValue: h.kind })}
            </Text>
          ))}
        </View>
      ) : null}

      <PrefillDeviations taxYear={taxYear} />

      {onDone ? (
        <Button onPress={onDone} style={styles.doneCta} testID="plausibilitaet-weiter">
          {tr('plausibilitaet.weiterZumVergleich')}
        </Button>
      ) : null}
    </ScrollView>
  )
}

function makeStyles(t: UiTheme) {
  const screen: ViewStyle = t.layout.flow.narrow
  const wideScreen: ViewStyle = t.layout.flow.wide
  const headerRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', marginBottom: t.space.s4 }
  const heading: TextStyle = {
    ...t.type.title,
    color: t.color.tinte,
    marginBottom: t.space.s3,
  }
  const workdaysNote: TextStyle = { ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s3 }
  const submittable: TextStyle = { ...t.type.cardTitle, color: t.color.ok, marginBottom: t.space.s4 }
  const notSubmittable: TextStyle = { ...t.type.cardTitle, color: t.color.warn, marginBottom: t.space.s4 }
  const block: ViewStyle = { marginBottom: t.space.s4, padding: t.space.s3, backgroundColor: t.color.karte, borderWidth: t.space.kontur, borderColor: t.color.linieWeich, borderRadius: t.radius.s }
  const blockHeading: TextStyle = { ...t.type.itemTitle, color: t.color.tinte, marginBottom: t.space.s2 }
  const conflictItem: TextStyle = { ...t.type.small, color: t.color.fehler, marginBottom: t.space.s1 }
  const noticeItem: TextStyle = { ...t.type.small, color: t.color.tinte2, marginBottom: t.space.s1 }
  const doneCta: ViewStyle = { marginTop: t.space.s4 }
  return { screen, wideScreen, headerRow, heading, werktageNote: workdaysNote, einreichbar: submittable, nichtEinreichbar: notSubmittable, block, blockHeading, widerspruchItem: conflictItem, hinweisItem: noticeItem, doneCta }
}
