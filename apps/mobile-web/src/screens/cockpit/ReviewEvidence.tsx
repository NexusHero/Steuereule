import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Text } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { Button, useTheme } from '@steuereule/ui'
import { getReceiptControllerListQueryKey, type ReceiptLinkDto, type ReceiptFilledFieldDto, type ReceiptResponseDto } from '@steuereule/api-client'
import { readReceiptInbox } from '../../lib/receipts/useReceiptInbox'
import { APP_NS } from '../../i18n/resources'
import { ReceiptFileModal } from '../shared/ReceiptFileModal'
import { ReviewRow } from './ReviewRow'
import type { Topic } from './reviewTopics'

function matches(topic: Topic, link: Omit<ReceiptLinkDto, 'confirmed' | 'receiptId' | 'person'> & { person?: string }) {
  if ((link.person ?? 'A') !== topic.person) return false
  const data = topic.data
  if (data.kind === 'rent') return link.screen === 'vermietung' && link.instance === data.propertyId && link.field === 'mieteinnahmen'
  if (data.kind === 'days') return link.screen === 'commute' && link.field === (data.second ? 'secondTravelDays' : 'travelDays')
  return link.screen === 'chLohnausweis' && ['bruttolohn-total', 'familienzulagenChf', 'familienzulagenImBruttolohn'].includes(link.field)
}

function contradicts(field: ReceiptFilledFieldDto, value: number | boolean) {
  if (field.field === 'familienzulagenImBruttolohn') return field.value !== String(value)
  if (field.field === 'mieteinnahmen') return !/^\d+$/.test(field.value) || Number(field.value) !== value
  return false
}

function evidenceFor(year: number, item: Topic, links: ReceiptLinkDto[], docs: ReceiptResponseDto[]) {
  const receipts = new Map<string, boolean>()
  for (const link of links) {
    if (matches(item, link)) receipts.set(link.receiptId, (receipts.get(link.receiptId) ?? true) && link.confirmed)
  }
  const fields: ReceiptFilledFieldDto[] = []
  for (const doc of docs) {
    for (const field of [...(doc.filledFields ?? []), ...(doc.pendingFields ?? [])]) {
      if (field.taxYear !== year || !matches(item, field)) continue
      fields.push(field)
      if (doc.hasFile && !receipts.has(doc.id)) receipts.set(doc.id, false)
    }
  }
  return { receipts, fields }
}

interface Props {
  item: Topic
  links: ReceiptLinkDto[]
  year: number
  children: (conflict: (value: number | boolean) => boolean) => ReactNode
}

export function ReviewEvidence({ item, links, year, children }: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const theme = useTheme()
  const [open, select] = useState<string | null>(null)
  const check = item.data.kind !== 'days'
  const docs = useQuery({ queryKey: [...getReceiptControllerListQueryKey(), 'cockpit', year], queryFn: readReceiptInbox,
    enabled: check, retry: false, gcTime: 0 })
  const note = { ...theme.type.body, color: theme.color.tinte }
  if (check && docs.isError) return <>
    <Text style={note} accessibilityRole="alert">{tr('cockpit.reading.unavailable')}</Text>
    <Button variant="ghost" onPress={() => void docs.refetch()}>{tr('cockpit.reading.retry')}</Button>
  </>
  if (check && (docs.isPending || docs.isFetching)) return <Text style={note}>{tr('cockpit.reading.loading')}</Text>
  const { receipts, fields } = evidenceFor(year, item, links, docs.data ?? [])
  return <>
    {Array.from(receipts, ([id, confirmed], index) => {
      const title = tr('cockpit.reading.evidence', { number: index + 1 })
      return open === id ? <ReceiptFileModal key={id} receiptId={id} fileName={title} onClose={() => select(null)} />
        : <ReviewRow key={id} label={title} detail={tr(confirmed ? 'cockpit.reading.evidenceOK' : 'cockpit.reading.evidenceCheck')} testID="review-evidence" onPress={() => select(id)} />
    })}
    {children(value => fields.some(field => contradicts(field, value)))}
  </>
}
