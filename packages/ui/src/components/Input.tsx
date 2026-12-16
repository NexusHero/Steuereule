import { useState, type ComponentRef, type Ref } from 'react'
import { Platform, TextInput, type TextInputProps, type TextStyle } from 'react-native'
import { autoCompleteProps, type InputAutoComplete } from '../lib/autoComplete'
import { useTheme, controlLine } from '../theme/useTheme'
import { fieldFill } from '../theme/ThemeProvider'

export type InputType = 'text' | 'email' | 'password' | 'numeric' | 'decimal'

export interface InputProps {
  readonly ref?: Ref<ComponentRef<typeof TextInput>>
  readonly type?: InputType
  readonly value: string
  readonly onChange: (value: string) => void
  readonly placeholder?: string
  readonly onSubmit?: () => void
  readonly testID?: string
  readonly autoFocus?: boolean
  readonly accessibilityLabel?: string
  readonly mono?: boolean
  readonly onFocus?: () => void
  readonly onBlur?: () => void
  /**
   * Autofill hint (#451). Numeric fields default to `off`: amounts must never be filled from
   * the browser's memory. Text fields without a hint leave the browser's own heuristics alone.
   */
  readonly autoComplete?: InputAutoComplete
  /** `characters` for codes that are written in capitals (IBAN). Defaults to `none`. */
  readonly autoCapitalize?: 'none' | 'characters'
}

const KEYBOARD_TYPE: Record<InputType, 'default' | 'email-address' | 'number-pad' | 'decimal-pad'> = {
  text: 'default',
  email: 'email-address',
  password: 'default',
  numeric: 'number-pad',
  decimal: 'decimal-pad',
}

export function Input({
  ref,
  type = 'text',
  value,
  onChange,
  placeholder,
  onSubmit,
  testID,
  autoFocus,
  accessibilityLabel,
  mono = false,
  onFocus,
  onBlur,
  autoComplete,
  autoCapitalize = 'none',
}: InputProps) {
  const t = useTheme()
  const [isFocused, setIsFocused] = useState(false)

  const style: TextStyle = {
    width: '100%',
    minHeight: 52,
    // The thicker focus contour takes its width from the padding, so the field never shifts.
    paddingHorizontal: t.space.s4 - (isFocused ? 2 - t.space.kontur : 0),
    paddingVertical: t.space.s3 - (isFocused ? 2 - t.space.kontur : 0),
    color: t.color.tinte,
    backgroundColor: fieldFill(t),
    // Quiet at rest (the control line still clears 3:1 against karte), ink once focused — no shadow. A Funke halo
    // outside the ink contour makes the active field findable at a glance in light mode (design audit #682).
    borderWidth: isFocused ? 2 : t.space.kontur,
    borderColor: isFocused ? t.color.tinte : controlLine(t),
    borderRadius: t.radius.s,
    fontFamily: mono && value !== '' ? t.font.mono : t.font.text,
    fontSize: mono ? t.size.l : t.size.m,
    ...(mono ? { letterSpacing: 0.04 * t.size.l, fontVariant: ['tabular-nums'] as const } : {}),
    ...((isFocused ? { outlineStyle: 'solid', outlineWidth: 3, outlineColor: t.color.funke, outlineOffset: 0 } : { outlineStyle: 'none', outlineWidth: 0 }) as any),
  }
  const hint = autoComplete ?? (type === 'numeric' || type === 'decimal' ? 'off' : undefined)
  const autofill = hint === undefined ? {} : (autoCompleteProps(hint, Platform.OS) as Pick<TextInputProps, 'autoComplete' | 'textContentType'>)
  return (
    <TextInput
      ref={ref}
      testID={testID}
      autoFocus={autoFocus}
      {...autofill}
      accessibilityLabel={accessibilityLabel}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={t.color.tinte2}
      secureTextEntry={type === 'password'}
      keyboardType={KEYBOARD_TYPE[type]}
      autoCapitalize={autoCapitalize}
      autoCorrect={false}
      onSubmitEditing={onSubmit}
      onFocus={() => {
        setIsFocused(true)
        onFocus?.()
      }}
      onBlur={() => {
        setIsFocused(false)
        onBlur?.()
      }}
      style={style}
    />
  )
}
