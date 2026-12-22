import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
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

export function useReviewSources(year: number, topics: Topic[], links: ReceiptLinkDto[]) {
  const enabled = topics.some(row => row.data.kind !== 'days')
  const query = useQuery({ queryKey: [...getReceiptControllerListQueryKey(), 'cockpit', year], queryFn: readReceiptInbox,
    enabled, retry: false, gcTime: 0 })
  const documents = query.data ?? []
  // A decision applies only to the exact evidence the person saw. A new draft must reopen a discrepancy.
  function evidenceKey(row: Topic) {
    return evidenceFor(year, row, links, documents).fields.map(field => [field.actionId, field.field, field.value])
  }
  function savedConflict(row: Topic) {
    const data = row.data
    if (data.kind === 'days') return false
    const saved = data.kind === 'rent' ? data.field.value : data.saved
    if (saved == null) return false
    return evidenceFor(year, row, links, documents).fields.some(field => contradicts(field, saved))
  }
  return { documents, evidenceKey, savedConflict, pending: enabled && (query.isPending || query.isFetching), failed: enabled && query.isError, retry: query.refetch }
}

interface Props {
  documents: ReceiptResponseDto[]
  item: Topic
  links: ReceiptLinkDto[]
  year: number
  children: (conflict: (value: number | boolean) => boolean) => ReactNode
}

export function ReviewEvidence({ item, links, year, documents, children }: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const [open, select] = useState<string | null>(null)
  const { receipts, fields } = evidenceFor(year, item, links, documents)
  return <>
    {Array.from(receipts, ([id, confirmed], index) => {
      const title = tr('cockpit.reading.evidence', { number: index + 1 })
      return open === id ? <ReceiptFileModal key={id} receiptId={id} fileName={title} onClose={() => select(null)} />
        : <ReviewRow key={id} label={title} detail={tr(confirmed ? 'cockpit.reading.evidenceOK' : 'cockpit.reading.evidenceCheck')} testID="review-evidence" onPress={() => select(id)} />
    })}
    {children(value => fields.some(field => contradicts(field, value)))}
  </>
}
