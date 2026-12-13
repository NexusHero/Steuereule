import { View, type ViewStyle } from 'react-native'
import { useTheme } from '../theme/useTheme'

const DOT = 8

/** The name of a tab that has something waiting: its label, then what waits ("Eule, neue Antwort"). */
export function tabName(label: string, badge: string | undefined): string | undefined {
  return badge === undefined ? undefined : `${label}, ${badge}`
}

// The tab name carries the unread state for assistive technology.
export function TabBadge({ inline = false }: { readonly inline?: boolean }) {
  const t = useTheme()
  // In a row with the label beside the icon the dot ends the row; over a stacked icon it sits at the icon's corner.
  const place: ViewStyle = inline ? { marginLeft: 'auto' } : { position: 'absolute', top: 6, right: '28%' }
  const dot: ViewStyle = {
    ...place,
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: t.color.tinte,
  }
  return <View style={dot} aria-hidden testID="tab-badge" />
}
