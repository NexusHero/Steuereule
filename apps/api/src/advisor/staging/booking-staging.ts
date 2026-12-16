import { Inject, Injectable } from '@nestjs/common'
import { ADVISOR_LEGAL_SOURCES, type AdvisorActionProposal } from '@steuereule/core'
import { instanceForBusiness } from '../../business/booking-field-access.js'
import { newActionId } from '../../common/action-id.js'
import { assertAiWritable } from '../../common/ai-write-policy.js'
import { checkPiiFree } from '../../ki/ki.adapter.js'
import type { BookingProposalInput, StagedDraft } from '../../receipt/document-staging.port.js'
import { toPublicAction } from '../advisor-shared.js'
import { StagedMessageWriter } from './staged-message-writer.js'

/** Booking drafts read from business receipts (ADR-0101 §6, §18). */
@Injectable()
export class BookingDraftStaging {
  constructor(@Inject(StagedMessageWriter) private readonly writer: StagedMessageWriter) {}

  /**
   * One pending draft on the `buchung` mask, its own reference as instance, so taking it posts exactly one
   * entry and its undo posts the Storno.
   */
  async stageBookingProposal(userId: string, taxYear: number, input: BookingProposalInput): Promise<StagedDraft> {
    assertAiWritable('buchung', 'entry')
    checkPiiFree({ label: input.label, reason: input.reason, summaryText: input.summaryText })
    await this.writer.ensureOwlModeOn(userId)
    const action: AdvisorActionProposal = {
      actionId: newActionId(),
      status: 'pending',
      screen: 'buchung',
      field: 'entry',
      instance: instanceForBusiness(input.business ?? 1, `beleg-${input.receiptId ?? newActionId()}`, input.person),
      label: input.label,
      previousValue: null,
      expectedPreviousValue: null,
      newValue: input.entry,
      beforeRefundEur: 0,
      afterRefundEur: 0,
      deltaEur: 0,
      effect: 'not-computable',
      effectHint: 'Die Wirkung zeigt die Schätzung, sobald die Buchung übernommen ist.',
      reason: input.reason,
      sourceId: 'estg-4-3',
      paragraph: ADVISOR_LEGAL_SOURCES['estg-4-3'].paragraph,
      ...(input.receiptId ? { receiptId: input.receiptId } : {}),
      ...(input.fromOcr ? { confidenceStatus: 'pruefen' as const, fieldReason: 'ocr_source' as const } : {}),
    }
    const { meta, message } = await this.writer.publish(userId, taxYear, { sources: ['estg-4-3'], action }, { content: input.summaryText, engine: input.engine, estimateEffects: false, checkPii: false })
    return { action: toPublicAction((meta.action ?? meta.actions?.[0])!), assistantMessage: message }
  }
}
