import { Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { historyStyles } from './historyStyles'
import type { InsightRow } from './historyTrends'

/**
 * The label-value rows of an insight as one list, each row one item: a screen reader hears „Tarif −0,4 Pp.“ as one
 * entry and the number of rows, instead of a label and a figure that belong to nothing. `style` keeps the caller's spacing.
 */
export function InsightRows({ rows, style }: { readonly rows: readonly InsightRow[]; readonly style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  const s = historyStyles(t)
  if (rows.length === 0) return null
  return (
    <View role="list" style={style}>
      {rows.map((r) => (
        <View key={r.label} role="listitem" style={[s.line, r.sum === true ? s.lineSum : null]}>
          <Text style={[s.lineLabel, r.sum === true ? s.strong : null]}>{r.label}</Text>
          <Text style={[s.lineValue, r.sum === true ? s.strong : null]}>{r.value}</Text>
        </View>
      ))}
    </View>
  )
}
