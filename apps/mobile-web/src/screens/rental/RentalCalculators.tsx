import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Feld, Input, useTheme } from '@steuereule/ui'
import { formatEuro } from '@steuereule/core'
import type { RentalFieldDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { parseGermanAmount } from '../../forms/germanNumber'
import { integerFrom } from '../../forms/integer'
import { wholeEurosFrom } from '../../forms/wholeEuros'

type Send = (data: RentalFieldDto) => void

/** Two inputs side by side whose result the mask records in one of its fields when either is left. */
function Calculator({
  index,
  first,
  second,
  result,
  onSend,
}: {
  readonly index: number
  readonly first: { readonly id: string; readonly label: string; readonly initial: string }
  readonly second: { readonly id: string; readonly label: string; readonly initial: string }
  readonly result: (a: string, b: string) => number | null
  readonly onSend: Send
}) {
  const t = useTheme()
  const { t: tr } = useTranslation(APP_NS)
  const [a, setA] = useState(first.initial)
  const [b, setB] = useState(second.initial)
  const [sent, setSent] = useState<number | null>(null)
  const value = result(a, b)
  const commit = () => {
    if (value === null || value === sent) return
    setSent(value)
    onSend({ kind: 'erfasst', value })
  }
  const input = (part: typeof first, text: string, set: (v: string) => void) => (
    <View style={{ flex: 1 }}>
      <Feld label={part.label}>
        <Input type="numeric" mono value={text} onChange={set} onBlur={commit} onSubmit={commit} accessibilityLabel={part.label} testID={`vermietung-${index}-${part.id}`} />
      </Feld>
    </View>
  )
  return (
    <View style={{ marginBottom: t.space.s3 }}>
      <View style={{ flexDirection: 'row', gap: t.space.s2 }}>
        {input(first, a, setA)}
        {input(second, b, setB)}
      </View>
      {value !== null ? <Text style={{ ...t.type.small, color: t.color.tinte2 }}>{tr('vermietung.rechner.ergebnis', { betrag: formatEuro(value) })}</Text> : null}
    </View>
  )
}

/** The Jahreskaltmiete as monthly rent times the months let, so nobody multiplies by hand. */
export function AnnualRentCalculator({ index, onSend }: { readonly index: number; readonly onSend: Send }) {
  const { t: tr } = useTranslation(APP_NS)
  return (
    <Calculator
      index={index}
      first={{ id: 'monatsmiete', label: tr('vermietung.rechner.monatsmiete'), initial: '' }}
      second={{ id: 'monate', label: tr('vermietung.rechner.monate'), initial: '12' }}
      result={(monthly, months) => {
        const rent = wholeEurosFrom(monthly)
        const count = integerFrom(months)
        return rent === null || count === null || count < 1 || count > 12 ? null : rent * count
      }}
      onSend={onSend}
    />
  )
}

/**
 * The building's share of the acquisition costs (only the building is depreciated, § 7 Abs. 4 EStG): the
 * purchase price with its costs, less the land's share in percent, so the costs are split like the price
 * (BMF-Arbeitshilfe zur Kaufpreisaufteilung). Nobody multiplies by hand.
 */
export function BuildingShareCalculator({ index, onSend }: { readonly index: number; readonly onSend: Send }) {
  const { t: tr } = useTranslation(APP_NS)
  return (
    <Calculator
      index={index}
      first={{ id: 'kaufpreis', label: tr('vermietung.rechner.kaufpreis'), initial: '' }}
      second={{ id: 'bodenanteil', label: tr('vermietung.rechner.bodenanteil'), initial: '' }}
      result={(price, landShare) => {
        const total = wholeEurosFrom(price)
        const percent = parseGermanAmount(landShare)
        return total === null || percent === null || percent > 100 ? null : Math.round((total * (100 - percent)) / 100)
      }}
      onSend={onSend}
    />
  )
}
