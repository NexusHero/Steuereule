import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Feld, Input } from '@steuereule/ui'
import { APP_NS } from '../../i18n/resources'
import { useCertificateEdit } from '../../forms/certificateEdits'
import { parseGermanAmount } from '../../forms/germanNumber'
import { wholeEurosFrom } from '../../forms/wholeEuros'

/** One field of the Anlage N-Gre facts: saved on Enter or blur; money retains rappen, days and percentages use their own validation. */
export function NGreInput({
  label,
  initial,
  controlledValue,
  onControlledChange,
  numeric = false,
  percentage = false,
  rappen = false,
  testID,
  onCommit,
}: {
  readonly label: string
  readonly initial: string
  readonly controlledValue?: string
  readonly onControlledChange?: (text: string) => void
  readonly numeric?: boolean
  readonly percentage?: boolean
  readonly rappen?: boolean
  readonly testID: string
  readonly onCommit: (text: string) => void
}) {
  const [internalText, setInternalText] = useState(() => {
    const value = rappen ? initial.replace('.', ',') : initial
    return rappen && value.includes(',') ? value.padEnd(value.indexOf(',') + 3, '0') : value
  })
  const text = controlledValue !== undefined ? controlledValue : internalText
  function setText(next: string) {
    if (onControlledChange) onControlledChange(next)
    else setInternalText(next)
  }
  const { t: tr } = useTranslation(APP_NS)
  const [unreadable, setUnreadable] = useState(false)
  const { markEdited, commit } = useCertificateEdit(() => {
    const trimmed = text.trim()
    if (!numeric || trimmed === '') {
      setUnreadable(false)
      onCommit(trimmed)
      return true
    }
    const parsed = rappen ? parseGermanAmount(trimmed) : wholeEurosFrom(trimmed)
    const amount = percentage && !/^(?:0|[1-9]\d?|100)$/.test(trimmed) ? null : parsed
    setUnreadable(amount === null)
    if (amount === null) return false
    const stored = String(amount)
    const shown = rappen && !Number.isInteger(amount) ? amount.toFixed(2).replace('.', ',') : stored
    if (shown !== text) setText(shown)
    onCommit(stored)
    return true
  })
  return (
    <Feld label={label} {...(unreadable ? { error: tr('betrag.unlesbar') } : {})}>
      <Input
        type={numeric ? 'numeric' : 'text'}
        value={text}
        onChange={(next) => { markEdited(); setText(next) }}
        onSubmit={commit}
        onBlur={commit}
        accessibilityLabel={label}
        testID={testID}
      />
    </Feld>
  )
}
