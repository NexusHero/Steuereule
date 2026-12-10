import { useEffect, useRef } from 'react'
import { Animated, Pressable, Text, View } from 'react-native'
import { Circle, Svg } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import { useReducedMotion, useTheme } from '@steuereule/ui'
import { Icon } from '../../icons/Icon'
import { StrokeIcon } from '../../icons/StrokeIcon'
import { APP_NS } from '../../i18n/resources'
import { DETAILS_RING_SIZE, makeStyles } from './CockpitScreen.styles'
import type { MasterDataLink } from './cockpitTypes'

const RING_STROKE = 3
const RING_RADIUS = (DETAILS_RING_SIZE - RING_STROKE) / 2
const RING_LENGTH = 2 * Math.PI * RING_RADIUS
const PULSE_MS = 180

/** The share of the needed details that is there, 0 to 1; null while one of the two numbers is not known. */
export function detailsProgress(missingCount: number | null, requiredCount: number | null): number | null {
  if (missingCount === null || requiredCount === null || requiredCount <= 0) return null
  return Math.min(1, Math.max(0, (requiredCount - missingCount) / requiredCount))
}

/** One short swell when the number changes, so the eye finds it; none on the first showing or with reduced motion. */
function usePulseOnChange(value: number | null): Animated.Value {
  const reducedMotion = useReducedMotion()
  const scale = useRef(new Animated.Value(1)).current
  const previous = useRef(value)
  useEffect(() => {
    const before = previous.current
    previous.current = value
    if (reducedMotion || before === null || value === null || before === value) return
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.15, duration: PULSE_MS, useNativeDriver: false }),
      Animated.timing(scale, { toValue: 1, duration: PULSE_MS, useNativeDriver: false }),
    ]).start()
  }, [value, reducedMotion, scale])
  return scale
}

/**
 * The way to the details for the return, level with the refund: a ring that fills with the details that are
 * there, the number still missing on its corner, and one word below. Complete is a tick and a lime 0, so the
 * state never hangs on the colour alone. An unknown number (loading, failed, guest) shows no number, never a 0.
 */
export function MasterDataBadge({ masterData }: { readonly masterData: MasterDataLink }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const styles = makeStyles(t)
  const { missingCount, requiredCount } = masterData
  const scale = usePulseOnChange(missingCount)
  const done = missingCount === 0
  const progress = detailsProgress(missingCount, requiredCount)
  const label = done ? tr('cockpit.stammdatenVollstaendig') : masterData.label
  const word = missingCount === null ? tr('cockpit.stammdatenKurz.unbekannt') : done ? tr('cockpit.stammdatenKurz.vollstaendig') : tr('cockpit.stammdatenKurz.fehlen', { count: missingCount })
  const centre = DETAILS_RING_SIZE / 2
  return (
    <Pressable accessibilityRole="button" aria-label={label} onPress={masterData.onPress} style={styles.detailsBadge} testID="cockpit-stammdaten">
      <Animated.View style={[styles.detailsRing, { transform: [{ scale }] }]}>
        <Svg width={DETAILS_RING_SIZE} height={DETAILS_RING_SIZE} style={styles.detailsRingSvg}>
          <Circle cx={centre} cy={centre} r={RING_RADIUS} stroke={t.color.linieWeich} strokeWidth={RING_STROKE} fill="none" />
          {progress !== null && progress > 0 ? (
            <Circle
              cx={centre}
              cy={centre}
              r={RING_RADIUS}
              stroke={t.color.tinte}
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={`${RING_LENGTH * progress} ${RING_LENGTH}`}
              fill="none"
              transform={`rotate(-90 ${centre} ${centre})`}
            />
          ) : null}
        </Svg>
        {done ? <StrokeIcon name="check" size={22} color={t.color.tinte} /> : <Icon name="form" size={22} />}
        {missingCount === null ? null : (
          <View style={done ? styles.detailsCountDone : styles.detailsCount}>
            <Text style={done ? styles.detailsCountDoneText : styles.detailsCountText} testID="cockpit-stammdaten-anzahl">
              {missingCount}
            </Text>
          </View>
        )}
      </Animated.View>
      <Text style={styles.detailsWord}>{word}</Text>
    </Pressable>
  )
}
