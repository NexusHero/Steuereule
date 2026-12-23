import { useReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button, Card, Chip, Feld, Input, useTheme } from '@steuereule/ui'
import { useCapitalControllerReplaceCertificates, type KapitalResponseDto } from '@steuereule/api-client'
import { aggregateCertificates, asCents, CAPITAL_FIELDS, CERTIFICATE_LIMIT, euroFromCents, formatEuroCents, isWithheldCapitalTax, type BankCertificate, type CapitalFieldId, type DepotOwner } from '@steuereule/core'
import { APP_NS } from '../../i18n/resources'
import { parseGermanCents, wageInputText } from '../../forms/germanNumber'

type Draft = Record<CapitalFieldId, string> & { name: string; inhaber: DepotOwner; receiptId: string | undefined }
type Statement = NonNullable<KapitalResponseDto['certificates']>[number]
function amounts<T>(convert: (key: CapitalFieldId) => T) {
  return Object.fromEntries(CAPITAL_FIELDS.map(k => [k, convert(k)])) as Record<CapitalFieldId, T>
}

function draft(row?: { [K in keyof Statement]?: Statement[K] | undefined }): Draft {
  const values = amounts(k => wageInputText(row?.[k]))
  return { ...values, receiptId: row?.receiptId, name: row?.name ?? '', inhaber: row?.inhaber ?? 'A' }
}

function initial(response: KapitalResponseDto) {
  if (response.certificates?.length) return response.certificates.map(draft)
  const prior = amounts(k => response[k].value ?? undefined)
  return [draft({ ...prior, inhaber: response.inhaber ?? 'A' })]
}

function parse(row: Draft): BankCertificate | null {
  const values = {} as Record<CapitalFieldId, ReturnType<typeof asCents>>
  for (const field of CAPITAL_FIELDS) {
    const count = parseGermanCents(row[field])
    if (count === null || !Number.isSafeInteger(count)) return null
    values[field] = asCents(count)
  }
  return { ...values, ...(row.receiptId ? { receiptId: row.receiptId } : {}), name: row.name.trim(), inhaber: row.inhaber }
}

function toClient(row: BankCertificate): Statement {
  const values = amounts(k => euroFromCents(row[k]))
  return { ...values, ...(row.receiptId ? { receiptId: row.receiptId } : {}), inhaber: row.inhaber, name: row.name }
}

export function BankRegister({ response, year, joint, cancel, saved }: {
  response: KapitalResponseDto; year: number; joint: boolean; cancel: () => void; saved: (value: KapitalResponseDto) => void
}) {
  const { t } = useTranslation(APP_NS)
  const theme = useTheme()
  const [rows, setRows] = useState(() => initial(response))
  const [selecting, setSelecting] = useState<number | null>(null)
  const inbox = useReceiptInbox({ enabled: selecting !== null })
  const documents = inbox.data?.pages.flatMap(page => page.items).filter(doc => doc.kind === 'Steuerbescheinigung' &&
    !doc.duplicateOf && doc.assignment.kind === 'zugeordnet' && doc.assignment.taxYear === year)
  const [attempted, setAttempted] = useState(false)
  const replace = useCapitalControllerReplaceCertificates()
  const entries = rows.map(parse).filter((row): row is BankCertificate => row !== null)
  const sums = rows.length === entries.length && (rows.length || response.certificates?.length) ? aggregateCertificates(entries) : null
  const label = (field: CapitalFieldId) => field === 'kapitalertraege' ? t('kapital.feld.label') : t(`kapital.felder.${field}`)
  const text = { ...theme.type.body, color: theme.color.tinte }
  const update = (index: number, patch: Partial<Draft>) => setRows(rows.map((row, i) => i === index ? { ...row, ...patch } : row))
  function save() {
    setAttempted(true)
    if (!sums || replace.isPending) return
    replace.mutate({ jahr: year, data: { certificates: entries.map(toClient) } }, { onSuccess: result => saved(result.data) })
  }
  return <ScrollView contentContainerStyle={{ padding: theme.space.s4, gap: theme.space.s3 }}>
    <Text style={text}>{t('banks.note')}</Text>
    {!response.certificates?.length && CAPITAL_FIELDS.some(key => response[key].kind !== 'offen') && <Text style={text}>{t('banks.old')}</Text>}
    {rows.map((row, index) => <Card key={index}>
      <Feld label={t('banks.name')}><Input value={row.name} onChange={name => update(index, { name })} testID={`bank-${index}-name`} /></Feld>
      {(joint || row.inhaber !== 'A') && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.s2 }}>
        {(['A', 'B', 'gemeinsam'] as const).map(inhaber =>
          <Chip active={row.inhaber === inhaber} key={inhaber} onPress={() => update(index, { inhaber })}>{t(`kapital.inhaber.${inhaber}`)}</Chip>)}
      </View>}
      {CAPITAL_FIELDS.map(field => <Feld key={field} label={label(field)}>
        <Input type={isWithheldCapitalTax(field) ? 'decimal' : 'numeric'} value={row[field]} accessibilityLabel={label(field)}
          onChange={value => update(index, { [field]: value })} testID={`bank-${index}-${field}`} />
      </Feld>)}
      <Button variant="leise" onPress={() => setSelecting(selecting === index ? null : index)}>
        {t(row.receiptId ? 'banks.changeReceipt' : 'banks.linkReceipt')}
      </Button>
      {selecting === index && <>
        {inbox.isError && <Text>{t('evidenceReview.partial')}</Text>}
        {inbox.isFetching && <Text>{t('evidenceReview.loading')}</Text>}
        {documents?.length === 0 && !inbox.hasNextPage && <Text>{t('evidenceReview.missing')}</Text>}
        {documents?.map(doc => <Button variant="ghost" key={doc.id}
          disabled={rows.some((other, i) => i !== index && other.receiptId === doc.id)}
          onPress={() => { update(index, { receiptId: doc.id }); setSelecting(null) }}>{doc.fileName}</Button>)}
        {inbox.hasNextPage && <Button onPress={() => void inbox.fetchNextPage()}>{t('evidenceReview.more')}</Button>}
        {row.receiptId && <Button variant="leise" onPress={() => { update(index, { receiptId: undefined }); setSelecting(null) }}>{t('banks.unlinkReceipt')}</Button>}
      </>}
      <Button variant="leise" testID={`bank-${index}-remove`} onPress={() => { setSelecting(null); setRows(rows.filter((_, i) => i !== index)) }}>{t('banks.remove')}</Button>
    </Card>)}
    {rows.length < CERTIFICATE_LIMIT && <Button variant="ghost" testID="banks-add" onPress={() => setRows([...rows, draft()])}>{t('banks.add')}</Button>}
    {sums && rows.length > 0 && <Card>
      <Text style={text}>{t('banks.sum', { year })}</Text>
      {CAPITAL_FIELDS.map(field => <Text style={text} key={field}>{label(field)} · {formatEuroCents(euroFromCents(sums.total[field]))}</Text>)}
    </Card>}
    {!rows.length && !!response.certificates?.length && <Text style={text}>{t('banks.clear')}</Text>}
    {attempted && !sums && <Text accessibilityRole="alert" style={text}>{t('banks.invalid')}</Text>}
    {replace.isError && <Text accessibilityRole="alert" style={text}>{t('banks.error')}</Text>}
    <Button testID="banks-save" disabled={replace.isPending} onPress={save}>{t('banks.save')}</Button>
    <Button disabled={replace.isPending} variant="leise" onPress={cancel}>{t('banks.cancel')}</Button>
  </ScrollView>
}
