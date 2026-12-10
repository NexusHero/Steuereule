import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { Icon } from '../../icons/Icon'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from './CockpitScreen.styles'
import type { MasterDataLink } from './cockpitTypes'

/**
 * The way to the details for the return: a symbol with the number still missing below it, lime at 0.
 * An unknown number (loading, failed, guest) shows no number, never a 0.
 */
export function MasterDataBadge({ masterData }: { readonly masterData: MasterDataLink }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const { missingCount } = masterData
  const label = missingCount === 0 ? tr('cockpit.stammdatenVollstaendig') : masterData.label
  return (
    <Pressable accessibilityRole="button" aria-label={label} onPress={masterData.onPress} style={styles.detailsBadge} testID="cockpit-stammdaten">
      <Icon name="form" size={32} />
      {missingCount === null ? null : (
        <View style={missingCount === 0 ? styles.detailsCountDone : styles.detailsCount}>
          <Text style={missingCount === 0 ? styles.detailsCountDoneText : styles.detailsCountText} testID="cockpit-stammdaten-anzahl">
            {missingCount}
          </Text>
        </View>
      )}
    </Pressable>
  )
}
