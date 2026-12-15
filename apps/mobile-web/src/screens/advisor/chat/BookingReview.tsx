import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, DateInput, Feld, Input, Option, germanDateToIso, useTheme } from '@steuereule/ui'
import { parseBookingDraft, serializeBookingDraft, toGermanDate, type BookingDraft, type BookingTaxKey } from '@steuereule/core'
import { APP_NS } from '../../../i18n/resources'
import { parseGermanCents } from '../../shared/germanNumber'

/** Preserve the side, asset and reference of every line. Changes remain local until the user posts the reviewed card. */
export function BookingReview({ draft, onReview, onCancel }: {
  readonly draft: BookingDraft
  readonly onReview: (value: string) => void
  readonly onCancel: () => void
}) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const [day, setDay] = useState(toGermanDate(draft.date) ?? '')
  const [number, setNumber] = useState(draft.documentNumber)
  const [lines, setLines] = useState(() => draft.lines.map((line) => ({
    account: line.account,
    amount: (line.amount / 100).toFixed(2).replace('.', ','),
    taxKey: line.taxKey ?? 'none' as BookingTaxKey,
  })))
  const [invalid, setInvalid] = useState(false)
  const year = draft.date.slice(0, 4)
  function change(index: number, patch: Partial<typeof lines[number]>) {
    setLines((all) => all.map((line, i) => i === index ? { ...line, ...patch } : line))
    setInvalid(false)
  }
  function review() {
    const date = germanDateToIso(day)
    const entries = lines.map((line, i) => ({ ...draft.lines[i]!, ...line, amount: parseGermanCents(line.amount) ?? 0 }))
    const balance = entries.reduce((sum, line) => sum + (line.side === 'debit' ? line.amount : -line.amount), 0)
    if (!date?.startsWith(year + '-') || !number.trim() || balance !== 0) return setInvalid(true)
    const next = parseBookingDraft(serializeBookingDraft({ ...draft, date, documentNumber: number.trim(), lines: entries }))
    if (!next.ok) return setInvalid(true)
    onReview(serializeBookingDraft(next.draft))
  }
  return <View style={{ gap: t.space.s2 }}>
    <Text style={{ color: t.color.tinte }}>{tr('business.entwurf.pruefen')}</Text>
    <Feld label={tr('business.entwurf.zahlung')}>
      <DateInput value={day} onChange={setDay} min={year + '-01-01'} max={year + '-12-31'} calendarLabel={tr('datum.kalender')} accessibilityLabel={tr('business.entwurf.zahlung')} testID="review-date" />
    </Feld>
    <Feld label={tr('business.buch.beleg')}>
      <Input value={number} onChange={setNumber} accessibilityLabel={tr('business.buch.beleg')} testID="review-document" />
    </Feld>
    {lines.map((line, index) => {
      const debit = draft.lines[index]!.side === 'debit'
      const label = tr(debit ? 'business.buch.soll' : 'business.buch.haben')
      const options = new Set<BookingTaxKey>(['none', ...(debit ? ['vst19', 'vst7'] as const : ['ust19', 'ust7', 'ust0', 'kleinunternehmer', 'steuerfrei'] as const), draft.lines[index]!.taxKey ?? 'none'])
      return <View key={index}>
        <Feld label={label}>
          <Input type="numeric" value={line.account} onChange={(account) => change(index, { account })} accessibilityLabel={label} testID={`review-account-${index}`} />
        </Feld>
        <Feld label={tr('business.buch.betrag')}>
          <Input type="numeric" value={line.amount} onChange={(amount) => change(index, { amount })} accessibilityLabel={label + ' · ' + tr('business.buch.betrag')} testID={`review-amount-${index}`} />
        </Feld>
        <Feld label={tr('business.buch.steuerschluessel')}>
          <View>{[...options].map((taxKey) => <Option key={taxKey} selected={line.taxKey === taxKey} onPress={() => change(index, { taxKey })} testID={`review-key-${index}-${taxKey}`}>{tr(`business.steuerschluessel.${taxKey}`)}</Option>)}</View>
        </Feld>
      </View>
    })}
    {invalid ? <Text style={{ color: t.color.fehler }} accessibilityRole="alert">{tr('business.entwurf.ungueltig')}</Text> : null}
    <Button onPress={review} testID="review-preview">{tr('business.entwurf.vorschau')}</Button>
    <Button variant="ghost" onPress={onCancel}>{tr('business.entwurf.abbrechen')}</Button>
  </View>
}
