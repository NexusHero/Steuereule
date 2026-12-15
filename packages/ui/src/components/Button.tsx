import { Pressable, Text, type ViewStyle, type TextStyle, type StyleProp } from 'react-native'
import { type ReactNode } from 'react'
import { hapticMedium } from '../lib/haptics'
import { minTouchHeight } from '../lib/touch-target'
import { inkOnFunke, useTheme } from '../theme/useTheme'

/** `tinte` is the main action of a surface that carries no accent colour (the owl chat): ink, no lime. */
export type ButtonVariant = 'primaer' | 'ghost' | 'leise' | 'nacht' | 'tinte'

export interface ButtonProps {
  readonly variant?: ButtonVariant
  readonly disabled?: boolean
  readonly onPress?: () => void
  readonly style?: StyleProp<ViewStyle>
  readonly children: ReactNode
  /** A leading icon; decoration beside the label, which stays the button's name. */
  readonly icon?: ReactNode
  readonly accessibilityLabel?: string
  readonly testID?: string
}

const MIN_HEIGHT = 52

export function Button({ variant = 'primaer', disabled = false, onPress, style, children, icon, accessibilityLabel, testID }: ButtonProps) {
  const t = useTheme()

  const night = t.mode === 'dark' ? t.color.flaeche : t.color.nacht
  // A large soft lime turns olive on a dark page.
  const soft = t.mode === 'dark' ? t.color.flaeche : t.color.funkeWeich
  const bg: Record<ButtonVariant, string> = {
    primaer: t.color.funkeAktion,
    ghost: t.color.flaeche,
    leise: soft,
    // On a dark page the night colour is the card's own: the button takes the quiet fill and an outline.
    nacht: night,
    tinte: t.color.tinte,
  }
  const fg = variant === 'nacht' ? t.color.funke : variant === 'primaer' ? inkOnFunke(t) : variant === 'tinte' ? t.color.karte : t.color.tinte
  // "Funke ruhig": the hard offset shadow is the primary action's mark alone — one accent per
  // screen. Secondary variants sit flat, with a quiet fill (ghost) or none at all.
  const primary = variant === 'primaer'
  const border: Record<ButtonVariant, string> = {
    primaer: t.color.funkeAktion,
    // The fill is the card's own (one surface), so the outline and the label find it; the outline is the
    // hairline, not the control line, which WCAG 1.4.11 asks only of a control with nothing but an edge.
    ghost: t.color.linie,
    // In dark mode the soft and night fills are the card's own too: the outline sets them off.
    leise: t.mode === 'dark' ? t.color.linie : soft,
    nacht: t.mode === 'dark' ? t.color.linie : night,
    tinte: t.color.tinte,
  }

  const container: ViewStyle = {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: t.space.s2,
    minHeight: MIN_HEIGHT,
    paddingHorizontal: t.space.s5,
    paddingVertical: t.space.s1,
    backgroundColor: bg[variant],
    borderWidth: t.space.kontur,
    borderColor: border[variant],
    borderRadius: t.radius.m,
    ...(primary && !disabled ? t.shadow.hart : null),
  }
  const label: TextStyle = {
    flexShrink: 1,
    minWidth: 0,
    textAlign: 'center',
    color: fg,
    fontFamily: t.font.text,
    fontWeight: t.weight.schwer,
    fontSize: t.size.m,
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => {
        if (variant === 'primaer') void hapticMedium()
        onPress?.()
      }}
      style={({ pressed }) => [
        container,
        style,
        // Interactive-state styles come after the caller's `style` so they cannot be clobbered
        // (#178): layout props (margin, width, …) stay the caller's, the state affordance is ours.
        minTouchHeight(style, MIN_HEIGHT),
        disabled && { opacity: 0.4 },
        pressed && !disabled && (primary
          ? { transform: [{ translateX: 3 }, { translateY: 3 }], shadowOpacity: 0, elevation: 0 }
          : { opacity: 0.7 }),
      ]}
    >
      {icon}
      {typeof children === 'string' ? <Text style={label}>{children}</Text> : children}
    </Pressable>
  )
}
