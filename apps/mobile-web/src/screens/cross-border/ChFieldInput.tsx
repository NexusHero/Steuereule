import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Input, Feld, useTheme } from '@steuereule/ui'
import { SALARY_CERTIFICATE_SIGNED_FIELD } from '@steuereule/core'
import type { PutSalaryCertificateFieldDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { makeStyles } from './CrossBorderScreen.styles'
import { useState } from 'react'
import { useCertificateEdit } from '../../forms/certificateEdits'
import { salaryAmountFrom } from './salaryCertificateAmounts'

export function ChFieldInput({
  fieldId,
  digit,
  required = false,
  value,
  onChangeText,
  onCommit,
}: {
  readonly fieldId: string
  readonly digit: string
  readonly required?: boolean
  readonly value: string
  readonly onChangeText: (text: string) => void
  readonly onCommit: (value: PutSalaryCertificateFieldDto) => void
}) {
  const t = useTheme()
  const styles = makeStyles(t)
  const { t: tr } = useTranslation(APP_NS)
  const [unreadable, setUnreadable] = useState(false)
  const { markEdited, commit } = useCertificateEdit(() => {
    const trimmed = value.trim()
    const parsed = salaryAmountFrom(trimmed, fieldId)
    const invalid = trimmed !== '' && parsed === null
    setUnreadable(invalid)
    if (invalid) return false
    onCommit(parsed === null ? { kind: 'offen' } : { kind: 'erfasst', value: parsed })
    return true
  })
  const label = `${tr('grenzgaenger.lohnausweis.ziffer', { n: digit })} · ${tr(`grenzgaenger.lohnausweis.felder.${fieldId}`)}`
  return (
    <View style={required ? styles.requiredFieldWrapper : undefined}>
      {required ? (
        <View style={styles.requiredBadgeRow} testID={`ch-pflicht-${fieldId}`}>
          <Text style={styles.requiredBadgeText}>{tr('grenzgaenger.pflichtfeld')}</Text>
        </View>
      ) : null}
      <Feld label={label} {...(unreadable ? { error: tr('betrag.unlesbar') } : {})}>
        <Input
          // Ziffer 7 may be negative: the number pad has no minus sign.
          type={fieldId === SALARY_CERTIFICATE_SIGNED_FIELD ? 'text' : 'numeric'}
          accessibilityLabel={label}
          value={value}
          onChange={(next) => { markEdited(); onChangeText(next) }}
          placeholder="0"
          mono
          onSubmit={commit}
          onBlur={commit}
          testID={`ch-feld-${fieldId}`}
        />
      </Feld>
    </View>
  )
}
