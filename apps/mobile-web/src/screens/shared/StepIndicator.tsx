import { View, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { APP_NS } from '../../i18n/resources'
import { useTheme, type UiTheme } from '@steuereule/ui'

interface StepIndicatorProps {
  readonly step: number
  readonly total: number
}

export function StepIndicator({ step, total }: StepIndicatorProps) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const current = step + 1
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={tr('stepIndicator.position', { index: current, total })}
      aria-valuemin={1}
      aria-valuemax={total}
      aria-valuenow={current}
      style={styles.progressRow}
    >
      {Array.from({ length: total }).map((_, i) => (
        <View key={i} style={[styles.segment, i <= step ? styles.segmentFilled : null]} />
      ))}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const progressRow: ViewStyle = { flexDirection: 'row', gap: t.space.s1, flex: 1 }
  // Quiet track: open steps are a soft line, done steps lime — no ink outlines.
  const segment: ViewStyle = {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.color.linieWeich,
  }
  const segmentFilled: ViewStyle = { backgroundColor: t.color.funke }
  return { progressRow, segment, segmentFilled }
}
