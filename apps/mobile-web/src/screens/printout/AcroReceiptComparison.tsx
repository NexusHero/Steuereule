import { useState } from 'react'
import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme } from '@steuereule/ui'
import { formatDraftValue } from '@steuereule/core'
import type { ReceiptResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { ReceiptFileModal } from '../../documents/ReceiptFileModal'
import { parseGermanCents, wageInputText } from '../../forms/germanNumber'
import { parseAcroInput, type DirectAcroEdit } from './acroFieldEditing'

interface ComparisonProps {
  readonly year: number
  readonly spec: DirectAcroEdit
  readonly saved: string
  readonly draft: string | undefined
  readonly onReview: (value: string) => void
}

function appliedValues(docs: readonly ReceiptResponseDto[], year: number, spec: DirectAcroEdit) {
  const screen = spec.endpoint === 'ch' ? 'chLohnausweis' : spec.endpoint
  return docs.flatMap(doc => doc.filledFields
    .filter(field => field.taxYear === year && field.person === spec.person && field.instance === null &&
      field.screen === screen && field.field === spec.field)
    .map(field => ({ doc, field })))
}

// A sum field's applied value can include earlier receipts. Only offer an unambiguous,
// validated amount after the complete inbox has been checked. The comparison never writes.
function restorable(raw: string | undefined, spec: DirectAcroEdit, saved: string) {
  if (!raw || !/^\d{1,12}(?:\.\d{1,2})?$/.test(raw)) return null
  const input = wageInputText(raw)
  if (parseAcroInput(spec, input).kind !== 'value') return null
  return parseGermanCents(input) === parseGermanCents(saved) ? null : input
}

export function AcroReceiptComparison({ year, spec, saved, draft, onReview }: ComparisonProps) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<ReceiptResponseDto | null>(null)
  const inbox = useReceiptInbox({ enabled: open })
  const values = appliedValues(inbox.data?.pages.flatMap(page => page.items) ?? [], year, spec)
  const complete = inbox.isSuccess && !inbox.hasNextPage && !inbox.isFetching
  const previous = complete && values.length === 1 ? restorable(values[0]?.field.value, spec, saved) : null
  const text = { color: t.color.tinte }
  return <View style={{ gap: t.space.s1 }}>
    <Button variant="ghost" onPress={() => setOpen(!open)} testID="acro-sources">{tr('ausdruck.direkteingabe.quellen')}</Button>
    {open ? <>
      {inbox.isFetching ? <Text style={text}>{tr('belege.loading')}</Text> : null}
      {inbox.isError ? <Button variant="ghost" onPress={() => void inbox.refetch()}>{tr('belege.abgleich.fehler')}</Button> : null}
      {values.map(({ doc, field }) => <View key={`${doc.id}:${field.actionId}`}>
        <Text style={text}>{tr('ausdruck.direkteingabe.belegwert', { name: doc.fileName, amount: formatDraftValue(field.screen, field.field, field.value) })}</Text>
        {doc.hasFile ? <Button variant="ghost" onPress={() => setFile(doc)}>{tr('belege.quelleOeffnen')}</Button> : null}
      </View>)}
      {complete && !values.length ? <Text style={text}>{tr('ausdruck.direkteingabe.keinBelegwert')}</Text> : null}
      {values.length > 1 ? <Text style={text}>{tr('ausdruck.direkteingabe.mehrereBelege')}</Text> : null}
      {inbox.hasNextPage ? <Button variant="ghost" disabled={inbox.isFetching} onPress={() => void inbox.fetchNextPage()}>{tr('belege.abgleich.mehr')}</Button> : null}
      {previous && draft === undefined ? <Button variant="ghost" testID="acro-receipt-restore" onPress={() => onReview(previous)}>{tr('ausdruck.direkteingabe.belegEinsetzen')}</Button> : null}
      {previous && draft === previous ? <Text style={text} accessibilityLiveRegion="polite">{tr('ausdruck.direkteingabe.bestaetigen')}</Text> : null}
    </> : null}
    {file ? <ReceiptFileModal receiptId={file.id} fileName={file.fileName} onClose={() => setFile(null)} /> : null}
  </View>
}
