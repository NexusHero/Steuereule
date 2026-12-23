import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useBreakpoint, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { runningTaxYear } from '../../config/taxYear'
import { BackButton, BackButtonSpacer } from '../shared/BackButton'
import { screenHeaderStyles } from '../../forms/screenStyles'
import { PrepaymentPanel } from '../shared/PrepaymentPanel'
import { TaxDocumentUpload } from '../../documents/TaxDocumentUpload'

export interface PrepaymentScreenProps {
  readonly taxYear?: number
  readonly onBack?: () => void
}

/** „Vorauszahlungen“ from the cockpit (#652, ADR-0119): the notice, the next due date and the proposal. */
export function PrepaymentScreen({ taxYear = runningTaxYear(), onBack }: PrepaymentScreenProps) {
  const bp = useBreakpoint()
  const t = useTheme()
  const styles = screenHeaderStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  return (
    <ScrollView contentContainerStyle={bp === 's' ? t.layout.flow.narrow : t.layout.flow.wide} testID="screen-container">
      <View style={styles.headerRow}>{onBack ? <BackButton accessibilityLabel={tr('vorauszahlungen.zurueck')} onPress={onBack} /> : <BackButtonSpacer />}</View>
      <Text style={styles.heading} accessibilityRole="header">
        {tr('vorauszahlungen.titel', { jahr: taxYear })}
      </Text>
      <Text style={styles.help}>{tr('vorauszahlungen.hilfe')}</Text>
      <TaxDocumentUpload document="vorauszahlungsbescheid" taxYear={taxYear} testID="vorauszahlungen-dokument" />
      <PrepaymentPanel taxYear={taxYear} />
    </ScrollView>
  )
}
