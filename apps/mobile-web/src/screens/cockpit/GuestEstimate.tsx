import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Feld, Input, useTheme } from '@steuereule/ui'
import { taxEstimateEmployee, wageTaxCertificateStatus } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { wholeEurosOrUnreadable } from '../shared/amountField'
import { refundText } from './cockpitFormat'

const labels = { gross: 'guestEstimate.gross', tax: 'guestEstimate.tax', social: 'guestEstimate.social' } as const
const fields = ['gross', 'tax', 'social'] as const
type Amounts = Record<typeof fields[number], string>

function preview(year: number, values: Amounts) {
  const gross = wholeEurosOrUnreadable(values.gross)
  const tax = wholeEurosOrUnreadable(values.tax)
  const social = wholeEurosOrUnreadable(values.social)
  if (typeof gross !== 'number' || typeof tax !== 'number' || typeof social !== 'number') return null
  if (![gross, tax, social].every(Number.isSafeInteger)) return null
  const certificate = wageTaxCertificateStatus({
    bruttoarbeitslohn: { kind: 'erfasst', value: gross },
    lohnsteuer: { kind: 'erfasst', value: tax },
    sozialversicherung: { kind: 'erfasst', value: social },
  })
  if (!gross || certificate.kind === 'widerspruch') return 'invalid'
  const estimate = taxEstimateEmployee({
    year, bruttoarbeitslohn: gross, lohnsteuer: tax, sozialversicherung: social,
    soliWithheldEur: 'derive-from-wage-tax', commuterAllowance: 0, otherIncomeRelatedExpenses: 0,
    donations: 0, selfPaidKvPv: 0,
  })
  return estimate.kind === 'spanne' ? estimate.result : null
}

// Keep the three amounts out of the server-backed interview, query cache and navigation state.
export function GuestEstimate({ year, onAccount, onEdit }: { year: number; onAccount: () => void; onEdit: () => void }) {
  const theme = useTheme()
  const { t, i18n } = useTranslation(APP_NS)
  const [values, setValues] = useState<Amounts>({ gross: '', tax: '', social: '' })
  const result = preview(year, values)
  const body = { ...theme.type.body, color: theme.color.tinte }
  return (
    <Card>
      <View style={{ gap: theme.space.s3 }}>
        <Text accessibilityRole="header" style={{ ...theme.type.figureStrong, color: theme.color.tinte }}>{t('guestEstimate.title', { year })}</Text>
        <Text style={body}>{t('guestEstimate.intro')}</Text>
        {fields.map((field) => {
          const label = t(labels[field])
          const amount = wholeEurosOrUnreadable(values[field])
          const invalid = amount === 'unreadable' || (typeof amount === 'number' && !Number.isSafeInteger(amount))
          return (
            <Feld key={field} label={label} error={invalid ? t('guestEstimate.number') : ''}>
              <Input type="numeric" autoComplete="off" testID={`guest-${field}`} accessibilityLabel={label}
                value={values[field]} onChange={(value) => setValues((prev) => ({ ...prev, [field]: value }))} />
            </Feld>
          )
        })}
        {result === 'invalid' ? <Text accessibilityRole="alert" style={body}>{t('guestEstimate.invalid')}</Text> : result ? (
          <Text testID="guest-estimate" accessibilityLiveRegion="polite" style={{ ...theme.type.figureStrong, color: theme.color.tinte }}>
            {refundText({ kind: 'spanne', result }, t, i18n.language)}
          </Text>
        ) : null}
        <Text style={body}>{t('guestEstimate.assumptions')}</Text>
        <Button testID="cockpit-weiter" onPress={onAccount}>{t('guestEstimate.account')}</Button>
        <Button variant="ghost" onPress={onEdit}>{t('guestEstimate.edit')}</Button>
      </View>
    </Card>
  )
}
