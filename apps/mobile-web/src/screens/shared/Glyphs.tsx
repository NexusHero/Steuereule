import type { ReactNode } from 'react'
import { Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { StrokeIcon } from '../../icons/StrokeIcon'

/**
 * The few marks the app draws beside text — a fold-out chevron, a list dot — as line icons of the design
 * system rather than typed characters (▾ ▸ • …), which every font draws differently (design audit #682).
 */

interface DisclosureLabelProps {
  readonly open: boolean
  readonly children: ReactNode
  readonly style: TextStyle
  /** `down` (default) folds a block open below; `right` reads as „more behind this“. */
  readonly closedDirection?: 'down' | 'right'
  readonly testID?: string
}

/** A fold-out label: the text, then a chevron that turns when the block is open. */
export function DisclosureLabel({ open, children, style, closedDirection = 'down', testID }: DisclosureLabelProps) {
  const t = useTheme()
  const color = typeof style.color === 'string' ? style.color : t.color.tinte
  const closedIcon = closedDirection === 'right' ? 'chevronRight' : 'chevronDown'
  return (
    <View style={row(t.space.s1)} {...(testID ? { testID } : {})}>
      <Text style={[style, { flexShrink: 1 }]}>{children}</Text>
      <StrokeIcon name={open ? 'chevronUp' : closedIcon} size={16} color={color} />
    </View>
  )
}

interface BulletProps {
  readonly children: ReactNode
  readonly style: TextStyle
  readonly testID?: string
}

/** One item of a plain list: a small dot in the text colour, then the text, wrapped under itself. */
export function Bullet({ children, style, testID }: BulletProps) {
  const t = useTheme()
  const color = typeof style.color === 'string' ? style.color : t.color.tinte
  const lineHeight = typeof style.lineHeight === 'number' ? style.lineHeight : 20
  const dot: ViewStyle = { width: 5, height: 5, borderRadius: 3, backgroundColor: color, marginTop: (lineHeight - 5) / 2 }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.s2 }} {...(testID ? { testID } : {})}>
      <View style={dot} />
      <Text style={[style, { flex: 1 }]}>{children}</Text>
    </View>
  )
}

function row(gap: number): ViewStyle {
  return { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap }
}
