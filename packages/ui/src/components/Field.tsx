import { View, Text, type ViewStyle, type TextStyle } from 'react-native'
import { Children, cloneElement, isValidElement, type ReactNode } from 'react'
import { useTheme } from '../theme/useTheme'
import { Input, type InputProps } from './Input'

export interface FieldProps {
  readonly label: string
  readonly error?: string
  /** Set while a needed value is not there yet: the word (e.g. „fehlt“) stands beside the label with a dot, so it does not hang on colour. */
  readonly missing?: string
  readonly children: ReactNode
}

/**
 * The visible label is also the input's accessible name (WEB-19): a single `Input` child without an
 * `accessibilityLabel` of its own gets the label, so a screen reader never meets a nameless field.
 * Composite children (pickers, amount rows) name their own controls and are left alone.
 */
function namedByLabel(children: ReactNode, label: string): ReactNode {
  if (Children.count(children) !== 1 || !isValidElement<InputProps>(children) || children.type !== Input) return children
  if (children.props.accessibilityLabel !== undefined) return children
  return cloneElement(children, { accessibilityLabel: label })
}

export function Field({ label, error, missing, children }: FieldProps) {
  const t = useTheme()
  const wrap: ViewStyle = { marginBottom: t.space.s3 }
  const labelStyle: TextStyle = {
    fontSize: t.size.s,
    fontWeight: t.weight.fett,
    color: t.color.tinte,
    marginBottom: t.space.s1,
  }
  const labelRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.s2 }
  const missingRow: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: t.space.s1, marginBottom: t.space.s1 }
  const missingDot: ViewStyle = { width: 8, height: 8, borderRadius: t.radius.pille, backgroundColor: t.color.tinte }
  const missingText: TextStyle = { fontSize: t.size.xs, fontWeight: t.weight.fett, color: t.color.tinte }
  const errorStyle: TextStyle = { color: t.color.fehler, fontSize: t.size.s, marginTop: t.space.s1 }
  return (
    <View style={wrap}>
      {missing === undefined ? (
        <Text style={labelStyle}>{label}</Text>
      ) : (
        <View style={labelRow}>
          <Text style={[labelStyle, { flex: 1 }]}>{label}</Text>
          <View style={missingRow}>
            <View style={missingDot} />
            <Text style={missingText}>{missing}</Text>
          </View>
        </View>
      )}
      {namedByLabel(children, label)}
      {error !== undefined && error !== '' ? (
        <Text style={errorStyle} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  )
}
