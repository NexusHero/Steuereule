import { View, type ViewStyle } from 'react-native'

export interface CheckMarkProps {
  readonly color: string
  /** Height of the mark in points; the width follows. */
  readonly size?: number
}

/**
 * The chosen-state check of the design system, drawn from two strokes rather than typed as „✓“, which every
 * font draws differently (design audit #682). Hidden from screen readers: the state is read from the control.
 */
export function CheckMark({ color, size = 12 }: CheckMarkProps) {
  const stroke = Math.max(2, Math.round(size / 6))
  const box: ViewStyle = { width: size, height: size, alignItems: 'center', justifyContent: 'center' }
  const mark: ViewStyle = {
    width: size * 0.45,
    height: size * 0.85,
    borderRightWidth: stroke,
    borderBottomWidth: stroke,
    borderColor: color,
    transform: [{ translateY: -size * 0.08 }, { rotate: '45deg' }],
  }
  return (
    <View style={box} testID="check-mark" accessibilityElementsHidden importantForAccessibility="no" aria-hidden>
      <View style={mark} />
    </View>
  )
}
