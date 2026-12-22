import { Inject, Injectable } from '@nestjs/common'
import type { AdvisorCountedItem, AssignmentMember } from '@steuereule/core'
import type {
  BookingProposalInput,
  CountTarget,
  DocumentDraftsInput,
  DocumentStaging,
  HouseholdNames,
  LstbScanBatchInput,
  ReceiptDraftRecord,
  ReceiptProposalInput,
  StagedDraft,
  StagedDrafts,
} from '../receipt/document-staging.port.js'
import { BookingDraftStaging } from './staging/booking-staging.js'
import { DocumentDraftDecisions } from './staging/document-draft-decisions.js'
import { DocumentDraftLookup } from './staging/document-draft-lookup.js'
import { HouseholdNameLookup } from './staging/household-names.js'
import { LstbDraftStaging } from './staging/lstb-staging.js'
import { ReceiptDraftStaging } from './staging/receipt-staging.js'

/**
 * The advisor's side of DOCUMENT_STAGING (receipt/document-staging.port.ts): drafts read from documents,
 * staged as one owl message each (Zero-Write). It only routes each call to the part that does it: receipts
 * and other documents, bookings, the LStB scan, the draft lookups, the household names, and what happens to
 * a document's drafts when it moves.
 */
@Injectable()
export class AdvisorDocumentStaging implements DocumentStaging {
  constructor(
    @Inject(ReceiptDraftStaging) private readonly receipts: ReceiptDraftStaging,
    @Inject(BookingDraftStaging) private readonly bookings: BookingDraftStaging,
    @Inject(LstbDraftStaging) private readonly lstb: LstbDraftStaging,
    @Inject(DocumentDraftLookup) private readonly lookup: DocumentDraftLookup,
    @Inject(HouseholdNameLookup) private readonly names: HouseholdNameLookup,
    @Inject(DocumentDraftDecisions) private readonly decisions: DocumentDraftDecisions,
  ) {}

  bankListHint(userId: string, taxYear: number) {
    return this.receipts.bankListHint(userId, taxYear)
  }

  knownNamesForScrubbing(userId: string, taxYear: number): Promise<string[]> {
    return this.names.knownNamesForScrubbing(userId, taxYear)
  }

  receiptDrafts(userId: string, messageIds?: readonly string[], taxYear?: number): Promise<ReceiptDraftRecord[]> {
    return this.lookup.receiptDrafts(userId, messageIds, taxYear)
  }

  stageReceiptProposal(userId: string, taxYear: number, input: ReceiptProposalInput): Promise<StagedDraft> {
    return this.receipts.stageReceiptProposal(userId, taxYear, input)
  }

  stageBookingProposal(userId: string, taxYear: number, input: BookingProposalInput): Promise<StagedDraft> {
    return this.bookings.stageBookingProposal(userId, taxYear, input)
  }

  stageLstbScanBatch(userId: string, taxYear: number, input: LstbScanBatchInput): Promise<StagedDrafts> {
    return this.lstb.stageLstbScanBatch(userId, taxYear, input)
  }

  stageDocumentDrafts(userId: string, taxYear: number, input: DocumentDraftsInput): Promise<StagedDrafts> {
    return this.receipts.stageDocumentDrafts(userId, taxYear, input)
  }

  householdNames(userId: string, taxYear: number): Promise<HouseholdNames> {
    return this.names.householdNames(userId, taxYear)
  }

  householdMembers(userId: string, taxYear: number): Promise<AssignmentMember[]> {
    return this.names.householdMembers(userId, taxYear)
  }

  countedReceiptItems(userId: string, taxYear: number, target: CountTarget): Promise<AdvisorCountedItem[]> {
    return this.lookup.countedReceiptItems(userId, taxYear, target)
  }

  childForReceipt(userId: string, taxYear: number, text: string): Promise<{ id: string | null; children: number }> {
    return this.names.childForReceipt(userId, taxYear, text)
  }

  takeBackDocumentValues(userId: string, taxYear: number, receiptId: string): Promise<number> {
    return this.decisions.takeBackDocumentValues(userId, taxYear, receiptId)
  }

  applyDrafts(userId: string, taxYear: number, actionIds: readonly string[]): Promise<number> {
    return this.decisions.applyDrafts(userId, taxYear, actionIds)
  }

  markLstbActionsApplied(userId: string, taxYear: number, actionIds: readonly string[]): Promise<void> {
    return this.lstb.markLstbActionsApplied(userId, taxYear, actionIds)
  }
}
