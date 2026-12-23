import { useState } from 'react'
import { Pressable, ScrollView, Text, type TextStyle, type ViewStyle } from 'react-native'
import { Option, Sheet, controlLine, useTheme, type UiTheme } from '@steuereule/ui'

export interface PickerOption {
  readonly key: string
  readonly label: string
}

/**
 * The native counterpart of the web's `<select>` (ADR-0122 rule 9): a field that shows the choice and opens a
 * sheet with the whole list. The empty option is "nothing chosen", as on the web.
 */
export function NativeCatalogPicker({
  value,
  options,
  emptyLabel,
  accessibilityLabel,
  onChange,
  testID,
}: {
  readonly value: string | null
  readonly options: readonly PickerOption[]
  readonly emptyLabel: string
  readonly accessibilityLabel: string
  readonly onChange: (key: string | null) => void
  readonly testID: string
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const [open, setOpen] = useState(false)
  const shown = options.find((option) => option.key === value)?.label ?? emptyLabel

  function choose(key: string | null) {
    onChange(key)
    setOpen(false)
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}: ${shown}`}
        onPress={() => setOpen(true)}
        style={styles.field}
        testID={testID}
      >
        <Text style={styles.fieldText}>{shown}</Text>
      </Pressable>
      {open ? (
        <Sheet onClose={() => setOpen(false)} testID={`${testID}-liste`}>
          <Text style={styles.title}>{accessibilityLabel}</Text>
          <ScrollView style={styles.list}>
            <Option selected={value === null} onPress={() => choose(null)} testID={`${testID}-leer`}>
              {emptyLabel}
            </Option>
            {options.map((option) => (
              <Option key={option.key} selected={option.key === value} onPress={() => choose(option.key)} testID={`${testID}-${option.key}`}>
                {option.label}
              </Option>
            ))}
          </ScrollView>
        </Sheet>
      ) : null}
    </>
  )
}

function makeStyles(t: UiTheme) {
  const field: ViewStyle = {
    width: '100%',
    minHeight: 52,
    justifyContent: 'center',
    padding: t.space.s3,
    borderRadius: t.radius.s,
    borderWidth: t.space.kontur,
    borderColor: controlLine(t),
    backgroundColor: t.color.karte,
  }
  const fieldText: TextStyle = { ...t.type.body, color: t.color.tinte }
  const title: TextStyle = { ...t.type.cardTitle, color: t.color.tinte }
  const list: ViewStyle = { maxHeight: 420 }
  return { field, fieldText, title, list }
}
