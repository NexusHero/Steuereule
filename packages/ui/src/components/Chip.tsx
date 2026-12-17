import { Pressable, Text, type ViewStyle, type TextStyle, type StyleProp } from 'react-native'
import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react'
import { minTouchHeight } from '../lib/touch-target'
import { inkOnFunke, useTheme } from '../theme/useTheme'
import { CheckMark } from './CheckMark'

export type ChipVariant = 'standard' | 'src' | 'pro'

export interface ChipProps {
  readonly autoFocus?: boolean
  readonly variant?: ChipVariant
  readonly active?: boolean
  readonly onPress?: () => void
  readonly style?: StyleProp<ViewStyle>
  readonly children: ReactNode
  readonly testID?: string
}

const MIN_HEIGHT = 44

export function Chip({ autoFocus = false, variant = 'standard', active = false, onPress, style, children, testID }: ChipProps) {
  const t = useTheme()
  const ref = useRef<ComponentRef<typeof Pressable>>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])
  // Quiet at rest, the quiet fill (white or the card's graphite) with an outline; a chosen chip is unmistakable: full lime, ink contour and a check mark, so the
  // state never rests on a soft tint alone (WCAG 1.4.1, 1.4.11 — soft lime is ~1.1:1 on a card).
  const night = t.mode === 'dark' ? t.color.flaeche : t.color.nacht
  const bg = active
    ? t.color.funke
    : variant === 'src'
      ? t.color.funkeWeich
      : variant === 'pro'
        ? night
        : t.color.flaeche
  const fg = active ? inkOnFunke(t) : variant === 'pro' ? t.color.funke : t.color.tinte

  const container: ViewStyle = {
    alignSelf: 'flex-start',
    // A long label wraps inside the chip instead of running past the screen edge.
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    // 44 pt is the smallest touch target (WCAG 2.5.5, Apple HIG) — WEB-23.
    minHeight: MIN_HEIGHT,
    paddingVertical: 4,
    paddingHorizontal: 14,
    backgroundColor: bg,
    borderWidth: t.space.kontur,
    borderColor: active ? t.color.tinte : variant === 'pro' && t.mode !== 'dark' ? night : t.color.linie,
    borderRadius: t.radius.s,
  }
  const label: TextStyle = { fontSize: t.size.s, fontWeight: t.weight.fett, color: fg, flexShrink: 1 }

  return (
    <Pressable
      ref={ref}
      testID={testID}
      accessibilityRole="button"
      // react-native-web writes nothing for accessibilityState: the attribute is what a screen reader hears.
      aria-pressed={active}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        container,
        style,
        // State and touch-target styles follow the caller's `style` so they always win (#178).
        minTouchHeight(style, MIN_HEIGHT),
        pressed && { opacity: 0.7 },
      ]}
    >
      {active ? <CheckMark color={fg} /> : null}
      {typeof children === 'string' ? <Text style={label}>{children}</Text> : children}
    </Pressable>
  )
}
