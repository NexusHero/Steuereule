import type { StoredDraft } from '../common/draft-money.js'
import type {
  Cents,
  AdvisorActionStatus,
  AdvisorCountedItem,
  AdvisorEngineInfo,
  AssignmentMember,
  ChDailyBenefitRemark,
  LstbExtractedField,
  LstbScanLine,
  OwlSourceId,
  ReceiptMark,
  Screen,
  WageTaxCertificateFieldId,
} from '@steuereule/core'
import type { AdvisorChatMessageDto } from '../common/dto/advisor-chat-message.dto.js'

/**
 * Drafts read from documents, staged as owl messages (Zero-Write: nothing is written until the user takes
 * them). The receipt module owns this port and the document readers (receipt, business, the scanners) depend
 * on it; the advisor binds it (AdvisorPortsModule), so none of the readers imports the advisor (ADR-0102).
 */
export const DOCUMENT_STAGING = Symbol('DOCUMENT_STAGING')

export interface DocumentStaging {
  bankListHint?(userId: string, taxYear: number): Promise<string | null>
  /** Every name that must not reach a model, for scrubbing a document's text before it is read. */
  knownNamesForScrubbing(userId: string, taxYear: number): Promise<string[]>
  /** The drafts from the requested year (default all years) that came from a Beleg, metadata only (ADR-0097): for its processing state. */
  receiptDrafts(userId: string, messageIds?: readonly string[], taxYear?: number): Promise<ReceiptDraftRecord[]>
  stageReceiptProposal(userId: string, taxYear: number, input: ReceiptProposalInput): Promise<StagedDraft>
  stageBookingProposal(userId: string, taxYear: number, input: BookingProposalInput): Promise<StagedDraft>
  stageLstbScanBatch(userId: string, taxYear: number, input: LstbScanBatchInput): Promise<StagedDrafts>
  stageDocumentDrafts(userId: string, taxYear: number, input: DocumentDraftsInput): Promise<StagedDrafts>
  /** The names on record for Person A and, in a joint return, Person B: only to tell whose a document is. */
  householdNames(userId: string, taxYear: number): Promise<HouseholdNames>
  /** A, B in a joint return and the children of the year, for the assignment of documents (ADR-0092). */
  householdMembers(userId: string, taxYear: number): Promise<AssignmentMember[]>
  /** What receipts already counted into a field that adds up, in applied drafts and the one waiting (ADR-0080). */
  countedReceiptItems(userId: string, taxYear: number, target: CountTarget): Promise<AdvisorCountedItem[]>
  /** The child a receipt is about; null when it stays unclear, with the number of children for the question. */
  childForReceipt(userId: string, taxYear: number, text: string): Promise<{ id: string | null; children: number }>
  /** Takes back what one document put into the return (ADR-0092 §4); returns how many applied drafts. */
  takeBackDocumentValues(userId: string, taxYear: number, receiptId: string): Promise<number>
  /** Takes the given pending drafts as the user's own click would; returns how many were applied. */
  applyDrafts(userId: string, taxYear: number, actionIds: readonly string[]): Promise<number>
  /** The LStB mask took the scan over: its drafts count as applied, the chat's alternatives as answered. */
  markLstbActionsApplied(userId: string, taxYear: number, actionIds: readonly string[]): Promise<void>
}

export interface StagedDraft {
  readonly action: StoredDraft
  readonly assistantMessage: AdvisorChatMessageDto
}

export interface StagedDrafts {
  readonly noValuesReason?: 'bankliste'
  readonly actions: StoredDraft[]
  readonly assistantMessage: AdvisorChatMessageDto
}

/**
 * An owl draft that came from a Beleg, as far as the Belege inbox needs it (ADR-0097): where it writes,
 * what it writes and where it stands. Never the text of a message.
 */
export interface ReceiptDraftRecord {
  readonly review?: {
    readonly choice: 'add' | 'replace' | 'manual' | 'confirm'
    readonly prior: string | null
    readonly effect: string | null
    readonly period: string | null
  }
  readonly messageId?: string
  readonly receiptId: string
  readonly taxYear: number
  readonly actionId: string
  readonly status: AdvisorActionStatus
  readonly screen: Screen
  readonly field: string
  readonly instance: string | null
  readonly person: 'A' | 'B'
  readonly label: string
  readonly newValue: string
}

/** A field (of a person, of a child) whose receipts are counted so none counts twice. */
export interface CountTarget {
  /** When reading the same pending upload again, an outdated sum can be rebuilt. */
  readonly retryReceiptId?: string | null | undefined
  readonly screen: Screen
  readonly field: string
  readonly person?: 'A' | 'B' | undefined
  readonly instance?: string | null | undefined
}

/** A receipt read for one field (and its companions), for `stageReceiptProposal`. */
export interface ReceiptProposalInput {
  readonly screen: Screen
  readonly field: string
  readonly newValue: string
  readonly companionFields?: Readonly<Record<string, string>> | undefined
  readonly label: string
  readonly reason: string
  readonly sourceId: OwlSourceId
  readonly summaryText: string
  readonly engine: AdvisorEngineInfo
  /** The stored Beleg this proposal was read from: applying it records `{ kind: 'beleg' }` provenance. */
  readonly receiptId?: string | null | undefined
  /** The donations this receipt adds (hashed, ADR-0080); the draft carries them with those still waiting. */
  readonly countedItems?: readonly AdvisorCountedItem[] | undefined
  /** A receipt read from a photo or scan is never offered as read (ADR-0060). */
  readonly fromOcr?: boolean | undefined
  /** Whose Werbungskosten they are (ADR-0092 §2): B's go to B's own record. */
  readonly person?: 'A' | 'B' | undefined
  /** Whose data the draft writes: B's record for Person B. */
  readonly digestUserId?: string | undefined
  /** Issuer (hashed), amount and date of the receipt, to tell the same one again from another (§6). */
  readonly receiptMark?: ReceiptMark | undefined
}

/** A booking read from a business receipt (ADR-0101 §6, §18): the entry draft as JSON, checked by the core. */
export interface BookingProposalInput {
  /** Core `serializeBookingDraft`; the book checks it again when the user takes it. */
  readonly entry: string
  readonly label: string
  readonly reason: string
  readonly summaryText: string
  readonly engine: AdvisorEngineInfo
  readonly receiptId?: string | null | undefined
  readonly fromOcr?: boolean | undefined
  readonly person?: 'A' | 'B' | undefined
  /** The business the draft books into (ADR-0101 §22); the first by default. */
  readonly business?: number | undefined
}

/** The fields of one scanned Lohnsteuerbescheinigung, for `stageLstbScanBatch`. */
export interface LstbScanBatchInput {
  readonly digestUserId?: string | undefined
  readonly receiptId: string | null
  readonly stage: 'deterministic' | 'llm_text_fallback'
  readonly taxYearOnDocument: number | null
  readonly person?: 'A' | 'B' | undefined
  /** Offer „zusätzlich“ and „ersetzen“ where a value is recorded already (the chat; the mask asks itself). */
  readonly askCombination?: boolean | undefined
  readonly engine: AdvisorEngineInfo
  readonly summaryText: string
  readonly fields: ReadonlyArray<{
    /** One of the three fields, or a further line of the mask (`LstbScanLine`). */
    readonly field: WageTaxCertificateFieldId | LstbScanLine
    readonly label: string
    readonly extracted: LstbExtractedField<Cents>
  }>
}

/** One field read from a document other than the LStB. */
export interface DocumentDraftField {
  readonly field: string
  readonly label: string
  /** A whole amount, or a text such as a date for the fields that take one. */
  readonly value: number | string
  readonly status: 'ok' | 'pruefen'
  readonly reason: LstbExtractedField['reason']
  /** Another mask than `screen` for this field (a child's Anlage Kind beside the parent's mask). */
  readonly screen?: Screen | undefined
  /** The row this field belongs to (a child). */
  readonly instance?: string | undefined
  /** Add to what is recorded or waiting instead of replacing it (a second insurer in the year, ADR-0080). */
  readonly accumulate?: boolean | undefined
  /** What this document counts into the field, so it is not counted again. */
  readonly countedItems?: readonly AdvisorCountedItem[] | undefined
}

/** The fields read from an uploaded document other than the LStB, for `stageDocumentDrafts`. */
export interface DocumentDraftsInput {
  readonly screen: Screen
  readonly person: 'A' | 'B'
  readonly digestUserId: string
  readonly receiptId: string | null
  readonly engine: AdvisorEngineInfo
  readonly summaryText: string
  readonly sourceId: OwlSourceId
  /** A paid-out daily benefit a Lohnausweis names in its remarks: the question about it carries the amount. */
  readonly dailyBenefit?: ChDailyBenefitRemark | null | undefined
  readonly fields: ReadonlyArray<DocumentDraftField>
}

/** The names on record for Person A and, in a joint return, Person B (`householdNames`). */
export interface HouseholdNames {
  A: { firstName: string | null; lastName: string | null }
  B: { firstName: string | null; lastName: string | null; recordable: boolean } | null
}
