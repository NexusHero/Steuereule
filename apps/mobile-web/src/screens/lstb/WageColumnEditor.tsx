import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Feld, Input, useTheme } from '@steuereule/ui'
import { centsFromEuro } from '@steuereule/core'
import { ApiError, invalidateTaxYear, useLstbControllerSetLines, type WageColumnDto, type WageColumnsDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { watchSaveResult } from '../../forms/saveFeedback'
import { parseGermanAmount } from '../../forms/germanNumber'
import type { SocialInsuranceLinesProps } from './socialInsurance.types'

type Fields = Partial<Record<keyof WageColumnDto, string>>
const asText = (cents?: number) => cents == null ? '' : Math.floor(cents / 100) + ',' + String(cents % 100).padStart(2, '0')
const amounts = (column?: WageColumnDto): Fields => ({
  grossCents: asText(column?.grossCents), wageTaxCents: asText(column?.wageTaxCents), soliCents: asText(column?.soliCents),
  churchCents: asText(column?.churchCents), spouseChurchCents: asText(column?.spouseChurchCents),
})

function columnOf(fields: Fields): WageColumnDto | null {
  const values: Partial<WageColumnDto> = {}
  for (const [field, raw] of Object.entries(fields)) {
    if (!raw.trim()) continue
    const amount = parseGermanAmount(raw)
    if (amount === null || amount > 999_999_999) return null
    values[field as keyof WageColumnDto] = centsFromEuro(amount)
  }
  const { grossCents, wageTaxCents, soliCents } = values
  if (grossCents == null || wageTaxCents == null || soliCents == null || wageTaxCents > grossCents) return null
  return { ...values, grossCents, wageTaxCents, soliCents }
}

export function WageColumnEditor({ stored, params, track, taxYear, close }: SocialInsuranceLinesProps & {
  readonly stored: WageColumnsDto | null
  readonly close: () => void
}) {
  const { t: tr } = useTranslation(APP_NS)
  const theme = useTheme()
  const client = useQueryClient()
  const save = useLstbControllerSetLines()
  const [values, setValues] = useState(() => ({ regular: amounts(stored?.regular), additional: amounts(stored?.additional) }))
  const [taxClass, setTaxClass] = useState(String(stored?.regularClass ?? ''))
  const [error, setError] = useState<string | null>(null)
  function showFailure(reason: unknown) {
    const body = reason instanceof ApiError ? reason.body as { details?: { wageLine?: unknown } } | null : null
    const line = body?.details?.wageLine
    if (line === 'class') return setError(tr('lstb.columns.classError'))
    if (typeof line === 'number' && Number.isInteger(line) && line >= 3 && line <= 7) {
      return setError(tr('lstb.columns.lineError', { line }))
    }
    setError(tr('lstb.columns.error'))
  }
  const labels = {
    grossCents: tr('lstb.columns.gross'), wageTaxCents: tr('lstb.columns.tax'), soliCents: tr('lstb.columns.soli'),
    churchCents: tr('lstb.columns.church'), spouseChurchCents: tr('lstb.columns.spouseChurch'),
  }
  function write(wageColumns: WageColumnsDto | null) {
    setError(null)
    const result = watchSaveResult(save.mutateAsync({ jahr: taxYear, data: { wageColumns }, ...(params ? { params } : {}) }))
      .then(async () => { await invalidateTaxYear(client, taxYear); close() })
    track('wageColumns', result)
    void result.catch(showFailure)
  }
  function submit() {
    const regular = columnOf(values.regular)
    const additional = columnOf(values.additional)
    if (!regular || !additional?.grossCents) return setError(tr('lstb.columns.error'))
    if (!/^[1-5]?$/.test(taxClass) || (taxClass && !regular.grossCents)) return setError(tr('lstb.columns.classError'))
    write({ regular, additional, ...(taxClass ? { regularClass: Number(taxClass) } : {}) })
  }
  const text = { color: theme.color.tinte }
  return <View style={{ gap: theme.space.s2 }}>
    <Text style={text}>{tr('lstb.columns.help')}</Text>
    <Text style={text}>{tr('lstb.columns.rounding')}</Text>
    <Feld label={tr('lstb.columns.taxClass')}>
      <Input type="numeric" accessibilityLabel={tr('lstb.columns.taxClass')} value={taxClass} onChange={setTaxClass} />
    </Feld>
    {(['regular', 'additional'] as const).map(side => {
      const title = side === 'regular' ? tr('lstb.columns.regular') : tr('lstb.columns.additional')
      return <View key={side} style={{ gap: theme.space.s2 }}>
        <Text style={text} accessibilityRole="header">{title}</Text>
        {(Object.keys(labels) as (keyof Fields)[]).map(field => <Feld key={field} label={labels[field]}>
          <Input type="decimal" mono accessibilityLabel={title + ' · ' + labels[field]} value={values[side][field] ?? ''}
            onChange={value => setValues(prev => ({ ...prev, [side]: { ...prev[side], [field]: value } }))} />
        </Feld>)}
      </View>
    })}
    {error ? <Text style={{ color: theme.color.fehler }} accessibilityRole="alert">{error}</Text> : null}
    <Button disabled={save.isPending} onPress={submit}>{tr('lstb.columns.save')}</Button>
    {stored ? <Button variant="ghost" disabled={save.isPending} onPress={() => write(null)}>{tr('lstb.columns.remove')}</Button> : null}
    <Button variant="ghost" disabled={save.isPending} onPress={close}>{tr('lstb.columns.cancel')}</Button>
  </View>
}
