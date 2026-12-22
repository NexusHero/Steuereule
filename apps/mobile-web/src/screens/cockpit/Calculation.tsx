import type { TaxEstimateDto } from '@steuereule/api-client'
import { formatEuro, formatEuroRange } from '@steuereule/core'
import { useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import { APP_NS } from '../../i18n/resources'
import { resultFigure } from '../shared/resultFigure'

type Amount = { from: number; to: number }

export function Calculation({ estimate }: { estimate: TaxEstimateDto }) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const rows = [
    ['cockpit.reading.basis', estimate.taxableIncome],
    ['cockpit.reading.tax', estimate.incomeTax],
    ['cockpit.reading.soli', estimate.solidaritaetszuschlag],
    ['cockpit.reading.church', estimate.churchTax?.due],
    ['cockpit.reading.withheld', estimate.churchTax?.withheld],
    ['cockpit.reading.credit', estimate.anrechnung],
    ['cockpit.reading.advance', estimate.prepayments],
  ] as const
  const format = (v: Amount | number) => typeof v === 'number' ? formatEuro(v) : v.from === v.to ? formatEuro(v.from) : formatEuroRange(v.from, v.to)
  const text = { ...t.type.small, color: t.color.tinte }
  return <View style={{ padding: t.space.s4, gap: t.space.s2, borderRadius: t.radius.m, backgroundColor: t.color.karte }} testID="cockpit-rechenweg">
    <Text style={{ ...t.type.body, color: t.color.tinte2 }}>{tr('cockpit.reading.mathInfo')}</Text>
    {rows.map(([key, amount]) => amount == null ? null : <View key={key} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.s1, justifyContent: 'space-between' }}>
      <Text style={text}>{tr(key)}</Text>
      <Text style={{ ...text, fontVariant: ['tabular-nums'] }}>{format(amount)}</Text>
    </View>)}
    {estimate.result ? <Text style={{ ...t.type.bodyStrong, color: t.color.tinte, fontVariant: ['tabular-nums'] }}>{estimatedBalance(estimate.result, tr)}</Text> : null}
  </View>
}

export function estimatedBalance(result: Amount, tr: Parameters<typeof resultFigure>[1]) {
  const { value, side } = resultFigure(result, tr)
  if (side === 'either') return value
  const key = side === 'refund' ? 'erstattungLabel' : side === 'backPayment' ? 'nachzahlungLabel' : 'ergebnisLabel'
  return tr(`cockpit.hero.${key}`) + ' · ' + value
}
