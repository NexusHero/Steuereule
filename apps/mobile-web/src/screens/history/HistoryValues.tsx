import { useState } from 'react'
import { Text, View, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'

interface HistoryValuesProps {
  readonly title: string
  readonly heads: readonly string[]
  readonly rows: readonly (readonly string[])[]
  readonly testID: string
}

/** Use the actual card width. A desktop column can be narrower than a tablet screen. */
export function HistoryValues({ title, heads, rows, testID }: HistoryValuesProps) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const viewport = useWindowDimensions()
  const [width, setWidth] = useState(viewport.width)
  const narrow = width > 0 && width < heads.length * 112
  const line: ViewStyle = { borderBottomWidth: 1, borderBottomColor: t.color.linieWeich }
  const row: ViewStyle = { ...line, flexDirection: 'row' }
  const value: TextStyle = { ...t.type.meta, color: t.color.tinte, fontVariant: ['tabular-nums'] }
  const cell: TextStyle = { ...value, flex: 1, minWidth: 0, paddingHorizontal: t.space.s2, paddingVertical: 6 }
  const heading: TextStyle = { ...t.type.meta, color: t.color.tinte2, fontWeight: t.weight.schwer }
  return (
    <View role="table" accessibilityLabel={tr('verlauf.datentabelle.a11y', { titel: title })} testID={testID}
      onLayout={({ nativeEvent }) => { if (nativeEvent.layout.width > 0) setWidth(nativeEvent.layout.width) }}>
      {!narrow && (
        <View role="row" style={row}>
          {heads.map((h) => <Text key={h} role="columnheader" style={[cell, heading]}>{h}</Text>)}
        </View>
      )}
      {rows.map(([year, ...values], index) => (
        <View key={`${year}-${index}`} role="row" style={narrow ? [line, { paddingVertical: t.space.s2, gap: 4 }] : row}>
          <Text role="rowheader" style={narrow ? [value, { fontWeight: t.weight.schwer }] : cell}>{year}</Text>
          {values.map((amount, i) => narrow ? (
            <View key={heads[i + 1]} role="cell" style={{ flexDirection: 'row', gap: t.space.s2, alignItems: 'baseline' }}>
              <Text style={[heading, { flex: 1 }]}>{heads[i + 1]}</Text>
              <Text style={[value, { maxWidth: '60%', textAlign: 'right' }]}>{amount}</Text>
            </View>
          ) : <Text key={heads[i + 1]} role="cell" style={cell}>{amount}</Text>)}
        </View>
      ))}
    </View>
  )
}
