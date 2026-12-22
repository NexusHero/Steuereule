import { useState } from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Button } from '@steuereule/ui'
import { euroFromCents, formatChf, formatEuroCents, parseDonationReceipt } from '@steuereule/core'
import type { ReceiptResponseDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { storedReceiptFile } from '../../lib/receipts/storedReceiptFile'
import { locateReceiptLine } from '../../lib/source'
import { SourcePage } from '../shared/SourcePage'

type Location = { file: File; page: number; line?: string; amount: string }

export function ReceiptLocation({ doc, field, year, value, person }: {
  doc: ReceiptResponseDto; field: string; year: number; value: string; person: 'A' | 'B'
}) {
  const { t } = useTranslation(APP_NS)
  const [detail, setDetail] = useState<Location | 'error' | 'loading' | null>(null)
  async function open() {
    if (detail) return setDetail(null)
    setDetail('loading')
    try {
      const file = await storedReceiptFile(doc)
      if (!file) return setDetail('error')
      const { extractDocumentTextOnDevice } = await import('../../lib/documentOcr')
      let pages: readonly string[] = []
      let total = 0
      const result = await extractDocumentTextOnDevice(file, { onPages: (read, length) => { pages = read; total = length } })
      if (result.kind === 'xml' || result.einvoice || total > pages.length) return setDetail('error')
      if (!pages.length) pages = [result.text]
      const gift = field === 'spenden-betrag' ? parseDonationReceipt(pages.join('\n')) : null
      if (gift?.taxYear && gift.taxYear !== year) return setDetail('error')
      const original = gift?.totalCents != null ? String(euroFromCents(gift.totalCents)) : value
      const match = locateReceiptLine(pages, field, original, person)
      if (!match) return setDetail('error')
      setDetail({ file, ...match, amount: (gift ? formatEuroCents : formatChf)(Number(original)) })
    } catch { setDetail('error') }
  }
  return <>
    <Button variant="ghost" disabled={detail === 'loading'} onPress={() => void open()} testID={'locate-' + doc.id + '-' + field}>
      {detail === 'loading' ? t('paperComparison.read') : detail ? t('reconcile.close') : t('reconcile.source')}
    </Button>
    {detail === 'error' && <Text accessibilityRole="alert">{t('reconcile.noSource')}</Text>}
    {detail && typeof detail === 'object' && <>
      <Text>{t('paperComparison.person', { person })} · {t('reconcile.raw', { year, amount: detail.amount })}</Text>
      <SourcePage {...detail} />
    </>}
  </>
}
