import { centsFromEuro } from '@steuereule/core'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Feld, Input, useTheme } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useCertificateEdit } from './certificateEdits'
import { integerFrom } from './integer'
import { eurosWithCentsOrUnreadable, wholeEurosOrUnreadable, type CommittedAmount } from './amountField'
import { unclearableFieldStyles } from './screenStyles'

interface UnclearableNumberFieldProps {
  readonly label: string
  readonly state: { readonly kind: string; readonly value?: number }
  readonly placeholder: string
  readonly unclearLabel: string
  readonly testID?: string
  /** A count or a year (digits only) instead of a euro amount typed the German way („18.000“). */
  readonly whole?: boolean
  readonly cents?: boolean
  readonly signed?: boolean
  readonly unclearTestID?: string
  readonly unit?: string
  readonly onRecorded: (value: number) => void
  readonly onUnclear: () => void
}

function wholeOrUnreadable(text: string): CommittedAmount {
  if (text.trim() === '') return null
  return integerFrom(text) ?? 'unreadable'
}

/** A whole-number field the user can also answer with "unclear". */
function centsText(value: number): string {
  const count = centsFromEuro(value)
  const digits = String(Math.abs(count)).padStart(3, '0')
  return `${count < 0 ? '-' : ''}${digits.slice(0, -2)},${digits.slice(-2)}`
}

export function UnclearableNumberField({ label, state, placeholder, unclearLabel, testID, whole = false, cents = false, signed = false, unclearTestID, unit, onRecorded, onUnclear }: UnclearableNumberFieldProps) {
  const s = unclearableFieldStyles(useTheme())
  const { t: tr } = useTranslation(APP_NS)
  const stored = state.kind === 'erfasst' && state.value !== undefined ? state.value : null
  const initialText = stored === null ? '' : cents ? centsText(stored) : String(stored)
  const [text, setText] = useState(initialText)
  const [unreadable, setUnreadable] = useState(false)
  const { commit, markEdited, dirty, cancel } = useCertificateEdit(saveValue)
  // The stored value is the field's starting point and follows the server after a save.
  useEffect(() => {
    if (dirty.current) return
    setText(initialText)
  }, [dirty, initialText, state.kind])

  function saveValue() {
    const value = whole ? wholeOrUnreadable(text) : cents ? eurosWithCentsOrUnreadable(text, signed) : wholeEurosOrUnreadable(text)
    // WEB-12: text the app cannot read is named at the field instead of silently not saved.
    setUnreadable(value === 'unreadable')
    // An emptied field saves nothing (the answer is a value or „Kann ich nicht lesen“), so it shows the stored
    // value again instead of looking cleared while the server keeps it.
    if (value === null && stored !== null) setText(initialText)
    if (value === 'unreadable') return false
    if (value !== null) setText(cents ? centsText(value) : String(value))
    if (value !== null && stored !== value) onRecorded(value)
    return true
  }

  return (
    <Feld label={label} {...(unreadable ? { error: tr(whole ? 'arbeitstage.zahlUnlesbar' : 'betrag.unlesbar') } : {})}>
      <View style={s.feldRow}>
        <Input
          type={cents ? 'decimal' : 'numeric'}
          mono
          // WEB-13: what is typed after „Kann ich nicht lesen“ is shown, and that is what a commit saves.
          value={text}
          onChange={(next) => {
            markEdited()
            setText(next)
            setUnreadable(false)
          }}
          placeholder={placeholder}
          onSubmit={commit}
          onBlur={commit}
          accessibilityLabel={`${label} (${unit ?? placeholder})`}
          {...(testID ? { testID } : {})}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            cancel()
            setText('')
            setUnreadable(false)
            onUnclear()
          }}
          {...(unclearTestID ? { testID: unclearTestID } : {})}
          style={s.unklarButton}
        >
          <Text style={state.kind === 'unklar' ? s.unklarActive : s.unklarLabel}>{unclearLabel}</Text>
        </Pressable>
      </View>
    </Feld>
  )
}
