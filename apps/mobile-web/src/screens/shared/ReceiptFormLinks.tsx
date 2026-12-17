import { useContext } from 'react'
import { NavigationContext } from '@react-navigation/native'
import { useTranslation } from 'react-i18next'
import { Button } from '@steuereule/ui'
import type { ReceiptResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useOptionalSetTaxYear } from '../../navigation/ShellState'
import { formLineForField } from './formLineMapping'
import { OFFICIAL_VORDRUCKE } from './officialFormNames'

type Filled = ReceiptResponseDto['filledFields']

/** One link per form and year, even when a wage statement supplies several lines. */
export function receiptForms(fields: Filled) {
  const links = new Map<string, { form: string; year: number; label: string }>()
  for (const field of fields) {
    const { form } = formLineForField(field.screen, field.field)
    const target = OFFICIAL_VORDRUCKE.find(f => f.title === form || f.short === form || f.title.startsWith(form + ' ('))
    if (target) links.set(field.taxYear + '-' + target.id, { form: target.id, year: field.taxYear, label: target.title })
  }
  return links
}

export function ReceiptFormLinks({ fields }: { readonly fields: Filled }) {
  const { t: tr } = useTranslation(APP_NS)
  const navigation = useContext(NavigationContext)
  const setYear = useOptionalSetTaxYear()
  if (!navigation) return null
  return <>{Array.from(receiptForms(fields), ([key, { form, year, label }]) => (
    <Button key={key} variant="ghost" testID={'receipt-form-' + key} onPress={() => {
      setYear?.(year)
      navigation.navigate('Cockpit', { screen: 'OfficialForm', params: { year, form } })
    }}>{tr('formular.oeffnen', { form: label + ' ' + year })}</Button>
  ))}</>
}
