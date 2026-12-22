import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ReceiptLinkDto } from '@steuereule/api-client'
import { APP_NS } from '../../i18n/resources'
import { ReceiptFileModal } from '../shared/ReceiptFileModal'
import { ReviewRow } from './ReviewRow'
import type { Topic } from './reviewTopics'

function matches(topic: Topic, link: ReceiptLinkDto) {
  if ((link.person ?? 'A') !== topic.person) return false
  const data = topic.data
  if (data.kind === 'rent') return link.screen === 'vermietung' && link.instance === data.propertyId && link.field === 'mieteinnahmen'
  if (data.kind === 'days') return link.screen === 'commute' && link.field === (data.second ? 'secondTravelDays' : 'travelDays')
  return link.screen === 'chLohnausweis' && ['bruttolohn-total', 'familienzulagenChf', 'familienzulagenImBruttolohn'].includes(link.field)
}

export function ReviewEvidence({ item, links }: { item: Topic; links: ReceiptLinkDto[] }) {
  const { t: tr } = useTranslation(APP_NS)
  const [open, select] = useState<string | null>(null)
  const receipts = new Map<string, boolean>()
  for (const link of links) {
    if (matches(item, link)) receipts.set(link.receiptId, (receipts.get(link.receiptId) ?? true) && link.confirmed)
  }
  return <>{Array.from(receipts, ([id, confirmed], index) => {
    const title = tr('cockpit.reading.evidence', { number: index + 1 })
    return open === id ? <ReceiptFileModal key={id} receiptId={id} fileName={title} onClose={() => select(null)} />
      : <ReviewRow key={id} label={title} detail={tr(confirmed ? 'cockpit.reading.evidenceOK' : 'cockpit.reading.evidenceCheck')} testID="review-evidence" onPress={() => select(id)} />
  })}</>
}
