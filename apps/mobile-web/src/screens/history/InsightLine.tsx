import { useState } from 'react'
import { Pressable, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { FLOW_CONTENT_MAX_WIDTH, useTheme, type UiTheme } from '@steuereule/ui'
import { historyStyles } from './historyStyles'
import type { Insight } from './historyTrends'

export interface InsightLineProps {
  readonly insight: Insight
  readonly testID: string
  /** The derivation's own id; `<testID>-herleitung` unless a caller already has a name for it. */
  readonly detailTestID?: string | undefined
}

/**
 * One line like a diff, its derivation on a tap (ADR-0098 §3, ADR-0120): the title is the whole claim,
 * the rows and notes under it say how it was reached. A button for the keyboard and the screen reader,
 * `aria-expanded` says whether the derivation is open. Without a derivation it is only the line.
 */
export function InsightLine({ insight, testID, detailTestID }: InsightLineProps) {
  const t = useTheme()
  const s = makeStyles(t)
  const [open, setOpen] = useState(false)
  if (insight.rows.length === 0 && insight.notes.length === 0) {
    return (
      <View style={s.wrap} testID={testID}>
        <Text style={s.body}>{insight.title}</Text>
      </View>
    )
  }
  return (
    <View style={s.wrap} testID={testID}>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen((v) => !v)} style={s.head}>
        <Text style={[s.body, s.headTitle]}>{insight.title}</Text>
        <Text style={s.muted}>{open ? '▾' : '▸'}</Text>
      </Pressable>
      {open ? (
        <View style={s.derivation} testID={detailTestID ?? `${testID}-herleitung`}>
          {insight.rows.map((r) => (
            <View key={r.label} style={[s.line, r.sum === true ? s.lineSum : null]}>
              <Text style={[s.lineLabel, r.sum === true ? s.strong : null]}>{r.label}</Text>
              <Text style={[s.lineValue, r.sum === true ? s.strong : null]}>{r.value}</Text>
            </View>
          ))}
          {insight.notes.map((n) => (
            <Text key={n} style={s.muted}>
              {n}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

function makeStyles(t: UiTheme) {
  const base = historyStyles(t)
  const wrap: ViewStyle = { width: '100%', maxWidth: FLOW_CONTENT_MAX_WIDTH, borderTopWidth: 1, borderTopColor: t.color.linieWeich, paddingVertical: t.space.s1 }
  const head: ViewStyle = { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: t.space.s2 }
  const headTitle: TextStyle = { flex: 1, minWidth: 0 }
  const derivation: ViewStyle = { gap: 4, paddingBottom: t.space.s2 }
  return { ...base, wrap, head, headTitle, derivation }
}
