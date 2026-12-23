import { useState, type ReactNode } from 'react'
import { Text } from 'react-native'
import { useTheme } from '@steuereule/ui'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { getReceiptControllerListQueryKey, receiptControllerReview, type ReceiptLinkDto, type ReceiptFilledFieldDto, type ReceiptReviewDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptFileModal } from '../../documents/ReceiptFileModal'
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

/** A scanned amount is evidence for the amount only. It never answers the inclusion question. */
function differentPay(field: ReceiptFilledFieldDto, item: Topic) {
  const data = item.data
  if (data.kind !== 'allowance') return false
  const saved = field.field === 'familienzulagenChf' ? data.amountChf : field.field === 'bruttolohn-total' ? data.grossChf : null
  return saved != null && (!/^\d+(?:\.\d{1,2})?$/.test(field.value) || Number(field.value) !== saved)
}

function evidenceFor(year: number, item: Topic, links: ReceiptLinkDto[], docs: ReceiptReviewDto[]) {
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
  // Refresh with inbox mutations, but fetch only the fields needed for this year.
  const query = useQuery({
    queryKey: [...getReceiptControllerListQueryKey(), 'cockpit', year],
    queryFn: async ({ signal }) => (await receiptControllerReview(year, { signal })).data,
    enabled, retry: false, gcTime: 0,
  })
  const documents = query.data ?? []
  // A decision applies only to the exact evidence the person saw. A new draft must reopen a discrepancy.
  function evidenceKey(row: Topic) {
    return evidenceFor(year, row, links, documents).fields.map(field => [field.actionId, field.field, field.value])
  }
  function savedConflict(row: Topic) {
    const data = row.data
    if (data.kind === 'days') return false
    const saved = data.kind === 'rent' ? data.field.value : data.saved
    return evidenceFor(year, row, links, documents).fields.some(field =>
      differentPay(field, row) || (saved != null && contradicts(field, saved)))
  }
  return { documents, evidenceKey, savedConflict, pending: enabled && query.isPending, refreshing: enabled && query.isRefetching, failed: enabled && query.isError, retry: query.refetch }
}

interface Props {
  documents: ReceiptReviewDto[]
  item: Topic
  links: ReceiptLinkDto[]
  year: number
  children: (conflict: (value: number | boolean) => boolean) => ReactNode
}

export function ReviewEvidence({ item, links, year, documents, children }: Props) {
  const { t: tr } = useTranslation(APP_NS)
  const t = useTheme()
  const [open, select] = useState<string | null>(null)
  const { receipts, fields } = evidenceFor(year, item, links, documents)
  return <>
    {fields.some(field => differentPay(field, item)) && <Text testID="review-scan-warning" accessibilityRole="alert"
      style={{ ...t.type.body, color: t.color.tinte }}>{tr('cockpit.reading.scanConflict')}</Text>}
    {Array.from(receipts, ([id, confirmed], index) => {
      const title = tr('cockpit.reading.evidence', { number: index + 1 })
      return open === id ? <ReceiptFileModal key={id} receiptId={id} fileName={title} onClose={() => select(null)} />
        : <ReviewRow key={id} label={title} detail={tr(confirmed ? 'cockpit.reading.evidenceOK' : 'cockpit.reading.evidenceCheck')} testID="review-evidence" onPress={() => select(id)} />
    })}
    {children(value => fields.some(field => contradicts(field, value)))}
  </>
}
