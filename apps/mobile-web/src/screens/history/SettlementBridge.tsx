import { AssumptionModels } from '../shared/AssumptionModels'
import { useState } from 'react'
import { View, Text } from 'react-native'
import { Button, useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { euroFromCents, formatEuroCents, paymentVariant, reconcileSettlement, type Cents, type ComparisonValues } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'

const pairs = [['eule', 'office'], ['eule', 'advisor'], ['advisor', 'office']] as const
type Column = typeof pairs[number][number]
type Names = Record<Column, string>
type Props = {
  year: number
  sources: Record<Column, ComparisonValues>
  names: Names
  label: (id: keyof ComparisonValues) => string
}

export function SettlementBridge({ year, sources, names, label }: Props) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const body = { ...theme.type.body, color: theme.color.tinte }
  const [chosen, setChosen] = useState<readonly [Column, Column] | null>(null)
  const [simulate, setSimulate] = useState(false)
  const available = pairs.filter(pair => pair.every(column => Object.keys(sources[column]).length > 0))
  const selected = chosen && available.some(pair => pair.every(column => chosen.includes(column))) ? chosen : available[0]
  if (!selected) return <AssumptionModels year={year} target={sources.office.erstattung?.amount ?? sources.advisor.erstattung?.amount} />
  const [from, to] = selected
  const left = sources[from]
  const right = sources[to]
  const bridge = reconcileSettlement(left, right)
  const alternative = paymentVariant(left, right)
  function amount(value: Cents | null, signed = false) {
    return value == null ? t('paperComparison.missing') : (signed && value > 0 ? '+' : '') + formatEuroCents(euroFromCents(value))
  }
  function change(pair: readonly [Column, Column]) {
    setChosen(pair)
    setSimulate(false)
  }
  return <View style={{ gap: theme.space.s2 }}>
    <Text style={{ ...theme.type.labelStrong, color: theme.color.tinte }}>{t('reconcile.title')}</Text>
    {available.map(pair => <Button key={pair.join()} testID={'bridge-' + pair.join('-')} variant="leise" onPress={() => change(pair)}>
      {names[pair[0]] + ' → ' + names[pair[1]]}
    </Button>)}
    <Text style={body}>{names[from]} · {amount(left.erstattung?.amount ?? null)} → {names[to]} · {amount(right.erstattung?.amount ?? null)}</Text>
    <Button testID="bridge-reverse" variant="ghost" onPress={() => change([to, from])}>{t('reconcile.reverse')}</Button>
    {bridge.steps.map(step => <Text style={body} key={step.field}>
      {label(step.field)} · {amount(step.before)} → {amount(step.after)} · {amount(step.effect, true)}
    </Text>)}
    <AssumptionModels year={year} target={right.erstattung?.amount} />
    <Text testID="bridge-result" accessibilityLiveRegion="polite" style={body}>{t('reconcile.summary', {
      change: amount(bridge.difference, true), explained: amount(bridge.explained, true), rest: amount(bridge.remainder, true),
    })}</Text>
    {bridge.difference == null && <Text style={body}>{t('reconcile.noBalance')}</Text>}
    <Text style={{ ...theme.type.small, color: theme.color.tinte2 }}>{t('reconcile.note')}</Text>
    {alternative ? <Button variant="leise" onPress={() => setSimulate(!simulate)}>{t('reconcile.checkPaid')}</Button>
      : <Text style={body}>{t('reconcile.payMissing')}</Text>}
    {simulate && alternative && <>
      <Text style={body}>{t('reconcile.payRule', { year })}</Text>
      <Text style={body}>{t('reconcile.alternative', {
        from: amount(alternative.before), to: amount(alternative.after), effect: amount(alternative.effect, true), rest: amount(alternative.remainder, true),
      })}</Text>
    </>}
  </View>
}
