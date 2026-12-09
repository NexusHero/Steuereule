import { Children, type ReactNode } from 'react'
import { View, type ViewStyle } from 'react-native'
import { useBreakpoint, useTheme, type Breakpoint } from '@steuereule/ui'

interface EvenGridProps {
  readonly children: ReactNode
  /** Columns per breakpoint; one column on a phone unless said otherwise. */
  readonly columns: Partial<Record<Breakpoint, number>>
  readonly style?: ViewStyle
  readonly testID?: string
}

/**
 * A grid whose cells all have one width, the last row too. A wrapping row with `flexGrow` stretched whatever was
 * left in the last row across the screen, so one tile or button stood alone at full width (design audit #682).
 */
export function EvenGrid({ children, columns, style, testID }: EvenGridProps) {
  const t = useTheme()
  const bp = useBreakpoint()
  const cols = Math.max(1, columns[bp] ?? (bp === 's' ? 1 : (columns.m ?? 1)))
  // toArray drops null, undefined and booleans, so a condition left false takes no cell.
  const items = Children.toArray(children)
  const rows: ReactNode[][] = []
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols))
  const row: ViewStyle = { flexDirection: 'row', gap: t.space.s3, width: '100%' }
  const cell: ViewStyle = { flex: 1, flexBasis: 0, minWidth: 0 }
  return (
    <View style={[{ gap: t.space.s3, width: '100%' }, style]} {...(testID ? { testID } : {})}>
      {rows.map((cells, r) => (
        <View key={r} style={row}>
          {cells.map((child, c) => (
            <View key={c} style={cell}>
              {child}
            </View>
          ))}
          {/* Empty cells keep the last row's cells as wide as the others. */}
          {Array.from({ length: cols - cells.length }, (_, c) => (
            <View key={`pad-${c}`} style={cell} />
          ))}
        </View>
      ))}
    </View>
  )
}
