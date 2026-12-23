import { View, Text, Pressable } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Card, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from './CrossBorderScreen.styles'
import { DisclosureLabel } from '../../icons/Glyphs'

export interface RequiredField {
  readonly id: string
  readonly label: string
  readonly open: boolean
}

/** The banner naming the required fields still open; the drawer state lives with the mask. */
export function CrossBorderMissingFields({
  openRequiredFields,
  drawerOpen,
  onToggleDrawer,
}: {
  readonly openRequiredFields: ReadonlyArray<RequiredField>
  readonly drawerOpen: boolean
  readonly onToggleDrawer: () => void
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  return (
    <Card style={styles.missingFieldsCard} testID="ch-offene-pflichtfelder-banner">
      <Pressable
        accessibilityRole="button"
        onPress={onToggleDrawer}
        style={styles.missingHeaderRow}
        testID="ch-offene-pflichtfelder-toggle"
      >
        <Text style={styles.missingBadgeText}>
          {tr('grenzgaenger.offenePflichtangaben', { count: openRequiredFields.length })}
        </Text>
        <DisclosureLabel open={drawerOpen} style={styles.missingChipText}>{drawerOpen ? tr('grenzgaenger.offeneAusblenden') : tr('grenzgaenger.offeneZeigen')}</DisclosureLabel>
      </Pressable>
      {drawerOpen ? (
        <View style={styles.missingChipsRow}>
          {openRequiredFields.map((item) => (
            <View key={item.id} style={styles.missingChip} testID={`ch-offen-chip-${item.id}`}>
              <Text style={styles.missingChipText}>{item.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  )
}
