import { useState } from 'react'
import { View, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, useTheme } from '@steuereule/ui'
import { formatDraftValue } from '@steuereule/core'
import { useConfirmationControllerGet, type ReceiptResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { outcomeOfReceipt } from '../../lib/receipts/receiptOutcome'
import { useReceiptStatusText } from '../../documents/ReceiptOutcomeLines'
import { ReceiptFormLinks } from '../../documents/ReceiptFormLinks'
import { ReceiptFileModal } from '../../documents/ReceiptFileModal'

/** Local comparison. Filenames, originals and linked values are never appended to a conversation. */
export function DocumentReview({ year }: { readonly year: number }) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const status = useReceiptStatusText()
  const inbox = useReceiptInbox()
  const confirmation = useConfirmationControllerGet(year)
  const [file, setFile] = useState<ReceiptResponseDto | null>(null)
  const values = confirmation.data?.data.annexes.flatMap((annex) => annex.values) ?? []
  const docs = (inbox.data?.pages.flatMap((page) => page.items) ?? []).filter((doc) =>
    doc.assignment.kind !== 'zugeordnet' || doc.assignment.taxYear === year ||
    doc.processing.draftsTaxYear === year || doc.filledFields.some((item) => item.taxYear === year))
  const text = { color: t.color.tinte }
  return <View style={{ gap: t.space.s2 }} testID="chat-document-report">
    <Text style={text} accessibilityRole="header">{tr('belege.abgleich.titel', { year, count: docs.length })}</Text>
    <Text style={text}>{tr('belege.abgleich.grenze')}</Text>
    {inbox.isFetching || confirmation.isFetching ? <Text style={text}>{tr('belege.loading')}</Text> : null}
    {inbox.isError || confirmation.isError ? <Button variant="ghost" onPress={() => {
      if (inbox.isError) void inbox.refetch()
      if (confirmation.isError) void confirmation.refetch()
    }}>{tr('belege.abgleich.fehler')}</Button> : null}
    {docs.map((doc) => <View key={doc.id} testID={`review-file-${doc.id}`}>
      <Text style={text}>{doc.fileName} · {status(outcomeOfReceipt(doc))}</Text>
      {doc.assignment.kind !== 'zugeordnet' || doc.assignment.taxYear !== year ? <Text style={text}>{tr('belege.abgleich.jahr')}</Text> : null}
      {doc.filledFields.filter((item) => item.taxYear === year).map((field) => {
        const match = values.find((value) => value.field === field.field && value.screen === field.screen &&
          value.instance === field.instance && (value.person ?? 'A') === field.person)
        const previous = formatDraftValue(field.screen, field.field, field.value)
        const current = match?.value != null ? formatDraftValue(field.screen, field.field, match.value) : null
        const changed = current !== null && (match?.value !== field.value || match?.provenance.kind === 'nutzer')
        return <Text key={field.actionId} style={text}>
          {field.person} · {field.label} · {previous}
          {changed ? ' → ' + tr(match?.provenance.kind === 'nutzer' ? 'belege.abgleich.manuell' : 'belege.abgleich.aktuell', { value: current }) : null}
          {current === null ? ' · ' + tr('belege.abgleich.offen') : null}
        </Text>
      })}
      <ReceiptFormLinks fields={doc.filledFields.filter(field => field.taxYear === year)} />
      {doc.hasFile ? <Button variant="ghost" onPress={() => setFile(doc)}>{tr('belege.quelleOeffnen')}</Button> : null}
    </View>)}
    {inbox.hasNextPage ? <Button variant="ghost" disabled={inbox.isFetching} onPress={() => void inbox.fetchNextPage()}>{tr('belege.abgleich.mehr')}</Button> : null}
    {file ? <ReceiptFileModal receiptId={file.id} fileName={file.fileName} onClose={() => setFile(null)} /> : null}
  </View>
}
