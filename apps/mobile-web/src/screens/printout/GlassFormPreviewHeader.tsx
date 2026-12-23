// The head of the open preview: heading, row summary, the view switch and the collapse button.
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Chip, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from './GlassFormPreviewStyles'
import { DisclosureLabel } from '../../icons/Glyphs'

export function GlassFormPreviewHeader({
  hideHeading,
  loading,
  sectionCount,
  totalRows,
  viewMode,
  onChangeViewMode,
  onCollapse,
}: {
  readonly hideHeading: boolean
  readonly loading: boolean
  readonly sectionCount: number
  readonly totalRows: number
  readonly viewMode: 'zeilen' | 'acroform'
  readonly onChangeViewMode: (mode: 'zeilen' | 'acroform') => void
  readonly onCollapse?: (() => void) | undefined
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)

  return (
    <View style={styles.headerRow}>
      <View style={styles.titleColumn}>
        {hideHeading ? null : (
          <Text style={styles.heading}>
            {tr('ausdruck.glasErklaerung.titel')}
          </Text>
        )}
        <Text style={styles.subheading}>
          {loading ? tr('formular.ladeZeilen') : totalRows > 0
            ? tr('ausdruck.glasErklaerung.zusammenfassung', { vordrucke: sectionCount, zeilen: totalRows })
            : tr('ausdruck.glasErklaerung.leer')}
        </Text>
      </View>
      <View style={styles.filterRow}>
        <Chip active={viewMode === 'zeilen'} onPress={() => onChangeViewMode('zeilen')}>
          {tr('ausdruck.glasErklaerung.ansichtZeilen')}
        </Chip>
        <Chip active={viewMode === 'acroform'} onPress={() => onChangeViewMode('acroform')}>
          {tr('ausdruck.glasErklaerung.ansichtVordruck')}
        </Chip>
        {onCollapse ? (
          <Pressable
            accessibilityRole="button"
            onPress={onCollapse}
            style={styles.toggleButton}
            testID="glass-form-preview-collapse"
          >
            <DisclosureLabel open style={styles.toggleButtonText}>
              {tr('ausdruck.glasErklaerung.schliessen')}
            </DisclosureLabel>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}
