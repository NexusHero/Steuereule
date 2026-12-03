import { Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { historyStyles } from './historyStyles'

/** One figure of the history: its label, its value, a sum line, and a note under it that belongs to this row only. */
export interface LabelValueRow {
  readonly label: string
  readonly value: string
  readonly sum?: boolean
  readonly note?: string | undefined
  readonly testID?: string
}

/**
 * Label-value rows as one list, each row one item: a screen reader hears „Tarif −0,4 Pp.“ as one entry and the
 * number of rows, instead of a label and a figure that belong to nothing. `style` keeps the caller's spacing.
 */
export function LabelValueRows({ rows, style }: { readonly rows: readonly LabelValueRow[]; readonly style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  const s = historyStyles(t)
  if (rows.length === 0) return null
  return (
    <View role="list" style={style}>
      {rows.map((r) => (
        <View key={r.label} role="listitem" style={s.rowItem} testID={r.testID}>
          <View style={[s.line, r.sum === true ? s.lineSum : null]}>
            <Text style={[s.lineLabel, r.sum === true ? s.strong : null]}>{r.label}</Text>
            <Text style={[s.lineValue, r.sum === true ? s.strong : null]}>{r.value}</Text>
          </View>
          {r.note !== undefined ? <Text style={s.muted}>{r.note}</Text> : null}
        </View>
      ))}
    </View>
  )
}
