import { Pressable, Text, type ViewStyle, type TextStyle, type StyleProp } from 'react-native'
import { type ReactNode } from 'react'
import { hapticMedium } from '../lib/haptics'
import { minTouchHeight } from '../lib/touch-target'
import { inkOnFunke, useTheme, controlLine } from '../theme/useTheme'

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
  readonly testID?: string
}

const MIN_HEIGHT = 52

export function Button({ variant = 'primaer', disabled = false, onPress, style, children, icon, testID }: ButtonProps) {
  const t = useTheme()

  const bg: Record<ButtonVariant, string> = {
    primaer: t.color.funke,
    ghost: t.color.karte,
    leise: t.color.funkeWeich,
    nacht: t.color.nacht,
    tinte: t.color.tinte,
  }
  const fg = variant === 'nacht' ? t.color.funke : variant === 'primaer' ? inkOnFunke(t) : variant === 'tinte' ? t.color.karte : t.color.tinte
  // "Funke ruhig": the hard offset shadow is the primary action's mark alone — one accent per
  // screen. Secondary variants sit flat, with a quiet contour (ghost) or none at all.
  const primary = variant === 'primaer'
  const border: Record<ButtonVariant, string> = {
    primaer: t.color.funke,
    // The control line keeps the boundary at ≥ 3:1 (WCAG 1.4.11) while reading far quieter than ink.
    ghost: controlLine(t),
    leise: t.color.funkeWeich,
    nacht: t.color.nacht,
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
    backgroundColor: bg[variant],
    borderWidth: t.space.kontur,
    borderColor: border[variant],
    borderRadius: t.radius.m,
    ...(primary && !disabled ? t.shadow.hart : null),
  }
  const label: TextStyle = {
    color: fg,
    fontFamily: t.font.text,
    fontWeight: t.weight.schwer,
    fontSize: t.size.m,
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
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
