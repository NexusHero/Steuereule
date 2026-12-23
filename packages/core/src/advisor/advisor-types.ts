import type { Cents } from '../common/cents'
// The data the owl's chat exchanges: drafts, message meta, chat messages and the case digest the
// owl reads. Types only, plus the fixed value lists they are built from. This file imports no module
// that imports it, so the advisor files share these types without an import cycle; the few types
// of the topic guard, the answer check and the line of thought that the message meta carries are
// declared here for that reason and re-exported where they belong.
import type { MaskedSpan } from '../common/masked-spans'
import type { AdvisorActionStatus } from '../domains/action-status'
import type { Profession } from '../domains/answers'
import type { LstbCalculationTerm, LstbExtractedFieldStatus, LstbFieldReason } from '../domains/lstb-parser'
import type { WorkExpenseAmounts } from '../domains/work-expenses'
import type { AdvisorModelFailure } from './advisor-failure'
import type { AdvisorPerson } from './advisor-household'
import type { AdvisorNoteChange } from './advisor-notes'
import type { PrintoutGapPlan } from './advisor-printout-plan'
import type { AdvisorQuestionRound, InterviewAreaChange } from './advisor-skills'
import type { StoredTransport } from '../interview/entry-rules'
import type { Marking, Screen } from '../interview/marking'
import type { OwlSourceId } from '../interview/owl-mode'

/**
 * A check on what the owl wrote, after the fact and without a model (ADR-0066 §7). The prompt asks
 * the model to behave; this finds the answers where it did not, and the app says so under the
 * answer. It never rewrites the text: a notice the user can read beats a silently edited answer.
 */
export type AdvisorAnswerNoticeKind = 'unbacked-amount' | 'claims-write' | 'nothing-prepared' | 'invented-source' | 'out-of-scope'

export interface AdvisorAnswerNotice {
  readonly kind: AdvisorAnswerNoticeKind
  /** For the user, in German. */
  readonly text: string
  /** For `unbacked-amount`: the amounts the app did not work out, so an opening can be written again without them. */
  readonly amounts?: readonly number[] | undefined
}

export const ADVISOR_THOUGHT_STEP_KINDS = ['status', 'tool'] as const
export type AdvisorThoughtStepKind = (typeof ADVISOR_THOUGHT_STEP_KINDS)[number]

export interface AdvisorThoughtStep {
  readonly kind: AdvisorThoughtStepKind
  /** What the owl is doing, in the user's language. */
  readonly label: string
  /** The tool's name, which picks the step's icon; only on tool steps. */
  readonly tool?: string | undefined
  /** What the tool found, in a few words and without personal data; absent while it runs. */
  readonly result?: string | undefined
  /** False when the tool refused (bad arguments, a field it may not write). */
  readonly ok?: boolean | undefined
}

export const ADVISOR_TOPIC_VERDICTS = ['tax', 'gray', 'off_topic'] as const
export type AdvisorTopicVerdict = (typeof ADVISOR_TOPIC_VERDICTS)[number]

/** Coarse, text-free categories: what is counted per user and day, never the message itself. */
export const ADVISOR_TOPIC_CATEGORIES = [
  'tax',
  'tax_adjacent',
  'general_finance',
  'legal',
  'programming',
  'creative',
  'recipe',
  'health',
  'chitchat',
  'meta',
  'injection',
  'other',
] as const
export type AdvisorTopicCategory = (typeof ADVISOR_TOPIC_CATEGORIES)[number]

export interface AdvisorTopicCheck {
  readonly verdict: AdvisorTopicVerdict
  readonly category: AdvisorTopicCategory
  /** ISO 639-1 code of the message, lower case; the refusal is said in it. */
  readonly language: string
}

/** What the turn ended up with: a verdict, or why there was none (the turn was let through). */
export type AdvisorTopicOutcome =
  | AdvisorTopicCheck
  | { readonly verdict: 'skipped' }
  | { readonly verdict: 'unavailable'; readonly reason: 'not_configured' | 'timeout' | 'error' | 'unreadable' }

export type AdvisorEffectKind = 'computed' | 'not-computable'

export interface AdvisorActionProposal {
  readonly actionId: string
  readonly status: AdvisorActionStatus
  readonly screen: Screen
  readonly field: string
  readonly instance: string | null
  /** Whose fields the draft writes in a joint return (ADR-0073): `B` is the spouse; absent means the user (A). */
  readonly person?: AdvisorPerson | undefined
  /** This draft created the row it writes (a new child or rental object, ADR-0091); undoing it removes a child again. */
  readonly createdRecord?: true | undefined
  readonly companionFields?: Readonly<Record<string, string>> | undefined
  /**
   * Drafts with the same group are alternatives (the two paths of a comparison): the user applies
   * one of them, never both together, and applying one drops the others. Drafts on the same field
   * are alternatives without a group (see `alternativeKeyOf`).
   */
  readonly alternativeGroup?: string | undefined
  /**
   * A document's amount where the field already holds one from another source (ADR-0092 §6): this draft
   * adds it on top (`add`, e.g. a second employer) or replaces what is there (`replace`, a correction).
   * The two come as alternatives; the user picks one, nothing is added or overwritten silently.
   */
  readonly combination?: 'add' | 'replace' | undefined
  /** Raw values of the companion fields when the draft was created; the stale check compares against them. */
  readonly companionExpectedValues?: Readonly<Record<string, string | null>> | undefined
  /** Server-internal: exact pre-apply state of every written field, so undo restores value and provenance. */
  readonly undoSnapshot?: readonly AdvisorUndoEntry[] | undefined
  /** ISO timestamps of the last apply / undo — the per-field trail of AI-applied changes. */
  readonly appliedAt?: string | undefined
  /** Only a selection can be undone. A newer draft replaces this one permanently. */
  readonly supersededBy?: readonly string[] | undefined
  readonly undoneAt?: string | undefined
  readonly label: string
  readonly previousValue: string | null
  readonly expectedPreviousValue?: string | null | undefined
  readonly newValue: string
  readonly beforeRefundEur: number
  readonly afterRefundEur: number
  readonly deltaEur: number
  /**
   * Where the euro figures come from. `computed`: the app's own estimate, once for the stored
   * return and once with this draft applied. `not-computable`: the estimate cannot say (the hint
   * tells the user why), and the three figures above are 0. Absent: the rough approximation of
   * the path without a database (ADR-0066).
   */
  readonly effect?: AdvisorEffectKind | undefined
  readonly effectHint?: string | undefined
  readonly reason: string
  readonly sourceId: OwlSourceId
  readonly paragraph?: string | undefined
  /** Optional receipt reference when a proposal originates from a scanned receipt (#444). */
  readonly receiptId?: string | undefined
  /**
   * Server-internal: the donations this draft counts, as hashed booking numbers and amount keys, so a
   * repeated receipt or a copy is not counted again (ADR-0080). Never sent to the client.
   */
  readonly countedItems?: readonly AdvisorCountedItem[] | undefined
  /**
   * Server-internal: the receipt of a sum field this draft came from — the issuer hashed, the amount and
   * the date — so the same receipt again asks „zusätzlich oder ersetzen?“ while another one adds up
   * (ADR-0092 §6). Never sent to the client.
   */
  readonly receiptMark?: { readonly issuer: string; readonly amount: string; readonly date: string | null } | undefined
  readonly confidenceStatus?: LstbExtractedFieldStatus | undefined
  readonly sourceLines?: readonly string[] | undefined
  readonly calculation?: readonly LstbCalculationTerm[] | undefined
  readonly fieldReason?: LstbFieldReason | null | undefined
}

export interface AdvisorCountedItem {
  /** Internal only. Keeps the individual sources of a joint draft linked after it supersedes its predecessor. */
  readonly receiptId?: string | undefined
  /** One contribution per uploaded receipt, even when it lists several donations. */
  readonly contributionCents?: Cents | undefined
  readonly invoiceCents?: Cents | undefined
  readonly ref: string | null
  readonly amountKey: string
  /** The period the document covers („01.01.2025 - 30.06.2025“), where it names one: a second insurer for another part of the year adds up. */
  readonly period?: string | undefined
}

export interface AdvisorUndoEntry {
  readonly key: string
  readonly previousValue: string | null
  readonly appliedValue: string | null
  readonly previousMarking: Omit<Marking, 'key' | 'value'> | null
  /** The basis change clears this dependent field. Restore it after the basis, guarded against intervening edits. */
  readonly clearedStatement?: { readonly basis?: readonly (string | null)[]; readonly previousValue: string | null; readonly previousMarking: Omit<Marking, 'key' | 'value'> | null }
}

export interface AdvisorEngineInfo {
  readonly mode: 'langgraph' | 'deterministic_fallback'
  readonly provider?: string | undefined
  readonly model?: string | undefined
  /** What the topic guard said about the question (ADR-0069): verdict and category, never the text. */
  readonly topic?: AdvisorTopicOutcome | undefined
}

export interface AdvisorTwoPathsProposal {
  readonly title: string
  readonly safePath: AdvisorActionProposal
  readonly maxPath: AdvisorActionProposal & { readonly evidenceHint: string }
  readonly sourceId: OwlSourceId
}

export interface AdvisorLstbScanMeta {
  readonly receiptId: string | null
  readonly stage: 'deterministic' | 'llm_text_fallback'
  readonly taxYearOnDocument: number | null
  readonly person?: 'A' | 'B' | undefined
  readonly actionIds: readonly string[]
}

export interface AdvisorMessageMeta {
  /**
   * On a user message: where its text was changed before the model read it, because the consent to personal
   * data was missing when it was sent (ADR-0091). The app shows these ranges struck through.
   */
  readonly masked?: readonly MaskedSpan[] | undefined
  readonly choices?: readonly string[] | undefined
  readonly action?: AdvisorActionProposal | undefined
  readonly actions?: readonly AdvisorActionProposal[] | undefined
  readonly lstbScan?: AdvisorLstbScanMeta | undefined
  readonly twoPaths?: AdvisorTwoPathsProposal | undefined
  readonly sources?: readonly OwlSourceId[] | undefined
  /** What the check of the finished answer found; shown by the app under the answer (ADR-0066 §7). */
  readonly notices?: readonly AdvisorAnswerNotice[] | undefined
  /** What the owl changed in the project notes in this answer; each change can be undone (#481). */
  readonly noteChanges?: readonly AdvisorNoteChange[] | undefined
  /** Additions to the user's own description of the situation the owl suggests; taken over with a tap (#501). */
  readonly situationSuggestions?: readonly string[] | undefined
  /** A round of questions with answers to tap, from the interview skill (#495). */
  readonly questionRound?: AdvisorQuestionRound | undefined
  /** Areas of the interview the owl marked as settled or reopened in this answer; stored, then dropped from the message. */
  readonly interviewChanges?: readonly InterviewAreaChange[] | undefined
  /** Turbo mode: the owl applied the drafts of this answer itself, without a click; each can be undone. */
  readonly turbo?: true | undefined
  /** Why the model did not answer this turn, when it did not (#487). */
  readonly modelFailure?: AdvisorModelFailure | undefined
  /** Server-internal: which engine produced the turn, kept with the drafts it proposed. */
  readonly engine?: AdvisorEngineInfo | undefined
  /** Server-internal: the turn was regenerated or edited away (#451 slice 1b); hidden from the chat. */
  readonly replaced?: true | undefined
  /**
   * Set on both messages of an opening (ADR-0067 §11): the user's placeholder is hidden in the chat,
   * the answer is the owl's opening. The fingerprint tells whether the case changed since.
   */
  readonly opening?: { readonly fingerprint: string; readonly stage: 'partial' | 'ready' } | undefined
  /** The steps the owl reported while working (status and tool labels), kept with the answer (#476). */
  readonly steps?: readonly string[] | undefined
  /** The same steps with their kind and, for tools, what each found; replaces `steps` on new answers. */
  readonly thoughtSteps?: readonly AdvisorThoughtStep[] | undefined
  /**
   * What the owl tried to prepare in this answer and could not (ADR-0066). Shown under the answer,
   * so the text can never claim a draft that does not exist without the user seeing it.
   */
  readonly notStaged?: readonly AdvisorNotStaged[] | undefined
  /**
   * The owl needed personal data (a name, a Steuer-ID, an address …) or the user wrote some, and
   * the user has not consented to personal data going to the model yet: the chat shows the consent
   * card under this answer (ADR-0091).
   */
  readonly personalDataConsentRequest?: true | undefined
  /** Server-internal: the printout gaps (`printoutGapKey`) this answer asked for, so the next does not ask them again unprompted. */
  readonly printoutGapsAsked?: readonly string[] | undefined
}

export interface AdvisorNotStaged {
  readonly label: string
  /** Why, in the user's language. */
  readonly reason: string
  /** The mask where the user can do it by hand; the chat offers to open it. */
  readonly screen?: Screen | undefined
}

/**
 * Lifecycle of a chat message (#476). An assistant message exists from the moment its turn starts:
 * `streaming` while the run is alive, then exactly one of the three final states.
 */
export const ADVISOR_MESSAGE_STATUSES = ['streaming', 'complete', 'aborted', 'failed'] as const
export type AdvisorMessageStatus = (typeof ADVISOR_MESSAGE_STATUSES)[number]

export const ADVISOR_FEEDBACK_RATINGS = ['up', 'down'] as const
export type AdvisorFeedbackRating = (typeof ADVISOR_FEEDBACK_RATINGS)[number]

/** Why an answer got a thumbs down; a fixed list so no free text leaves the encrypted history. */
export const ADVISOR_FEEDBACK_REASONS = ['falsch', 'unklar', 'nicht_hilfreich'] as const
export type AdvisorFeedbackReason = (typeof ADVISOR_FEEDBACK_REASONS)[number]

export interface AdvisorMessageFeedback {
  readonly rating: AdvisorFeedbackRating
  readonly reason?: AdvisorFeedbackReason | undefined
}

export interface AdvisorChatMessageView {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly content: string
  readonly meta: AdvisorMessageMeta | null
  readonly createdAt: string
  /** Absent on rows written before #476; read as `complete`. */
  readonly status?: AdvisorMessageStatus | undefined
  /** The provider's reasoning summary for this answer, if the model supplied one. */
  readonly reasoning?: string | undefined
  readonly feedback?: AdvisorMessageFeedback | null | undefined
  /** Set while `status` is `streaming`: the run a client can re-attach to. */
  readonly runId?: string | undefined
  /** How long the owl worked on a finished answer, in milliseconds. */
  readonly durationMs?: number | undefined
}

export interface CaseDigest {
  /** Validated selections only. Never copy a free-text answer into this object. */
  readonly interviewChoices?: Readonly<Record<string, string>>
  readonly taxYear: number
  readonly filingStatus: 'einzel' | 'zusammen'
  readonly profession?: Profession | undefined
  readonly lstbPersonA: {
    readonly grossWageEur: number | null
    readonly wageTaxEur: number | null
    readonly socialSecurityEur: number | null
  }
  readonly crossBorder: {
    readonly isCrossBorderCh: boolean
    readonly grossWageChf: number | null
    readonly withholdingTaxChf: number | null
    readonly pillar3aChf: number | null
    readonly healthInsuranceChf: number | null
    readonly dailyBenefitSource?: string | null
    readonly dailySicknessBenefitChf: number | null
    readonly nonReturnDays: number | null
  }
  readonly commuteAndWorkdays: {
    readonly workdays: number | null
    readonly homeOfficeAnswer: string | null
    readonly homeOfficeDays: number | null
    readonly claimHomeOffice?: boolean | null
    readonly travelDays?: number | null
    /** Absent until a commute mask exists. Its values take precedence over the interview. */
    readonly storedWays?: 1 | 2
    /** Saved, priced attendance only. Independent of a proposed change in the chat. */
    readonly savedAllowance?: {
      readonly commuteDays: number
      readonly commuteCents: Cents
      readonly homeOfficeCents: Cents
    }
    readonly distanceKm: number | null
    /**
     * The means of transport stored in the commute mask, per way (null: not entered); absent when
     * unknown, so a draft is never told it is missing then. Without it no Entfernungspauschale is computed.
     */
    readonly meansOfTransport?: StoredTransport | undefined
  }
  readonly catalogExpenses: {
    readonly hasTraining: boolean
    /** What the training cost, once the user has said so; null while only „Ja“ is known (#476). */
    readonly trainingCostsEur?: number | null | undefined
    readonly relocationCostsEur: number | null
    readonly donationsEur: number | null
    readonly selfPaidKvPvEur: number | null
    readonly riesterEur: number | null
    readonly doubleHouseholdRentEur: number | null
    /** Further Werbungskosten from the commute mask (ADR-0076): professional bodies, work tools, account fees, other. */
    readonly workExpenses?: WorkExpenseAmounts | undefined
    /** Deductible childcare of all children (80 %, at most 4.800 € each from 2025), a Sonderausgabe. */
    readonly childcareDeductionEur?: number | undefined
  }
  readonly childrenCount: number
  /** Ages of the children at the end of the tax year, as far as a birth date is known (#501). */
  readonly childrenAges?: readonly number[] | undefined
  readonly rentalObjectsCount: number
  readonly capitalGainEur: number | null
  readonly priorYearComparison: {
    readonly donationsEur: number | null
  }
  readonly openOwlHints: readonly {
    readonly id: string
    readonly fingerprint: string
    readonly title: string
    readonly message: string
    readonly sourceId: OwlSourceId
    readonly amountCent: Cents | null
  }[]
  readonly printoutMissingFields: readonly string[]
  readonly estimatedRefundEur: number | null
  /** Which basis interview questions (`job`, `ausland`) already have an answer; absent when unknown, so nothing is derived then. */
  readonly answeredBasis?: readonly string[] | undefined
  /**
   * The yes/no gates of the catalogue that already have an answer, with that answer („Ja“/„Nein“);
   * absent when unknown, so no gate draft is derived then.
   */
  readonly answeredGates?: Readonly<Record<string, string>> | undefined
  /** Everything else the interview and the masks know, in figures only (#501 follow-up). */
  readonly furtherFacts?: CaseFurtherFacts | undefined
  /** The business of the year (ADR-0101), in figures only; absent without one or with the switch off. */
  readonly business?: CaseBusiness | undefined
  /** The app's proposal to adjust the prepayments of the running year (§ 37 Abs. 3 EStG, ADR-0119); absent without one. */
  readonly prepaymentProposal?: CasePrepaymentProposal | undefined
}

/** What `prepaymentAdjustment` proposes for the running year, in figures only. */
export interface CasePrepaymentProposal {
  readonly year: number
  readonly kind: 'reduce' | 'increase'
  /** The prepayments of the year as the notice set them, whole euros. */
  readonly fixedEur: number
  readonly targetEur: number
  /** The next due date (ISO). */
  readonly nextDueDate: string
  /** The book was projected from the months that are over. */
  readonly projected: boolean
}

/** What the owl knows of the book: enough to check a booking draft and to explain the year. */
export interface CaseBusiness {
  readonly kind: 'freiberuf' | 'gewerbe' | null
  readonly mode: 'euer' | 'bilanz'
  readonly chart: 'SKR03' | 'SKR04'
  readonly lockedThrough: string | null
  readonly smallBusiness: boolean
  readonly profitSoFarEur: number
  /** Umsatzsteuer still to pay (+) or to get back (−) for the year; null for a Kleinunternehmer. */
  readonly vatBalanceEur: number | null
  readonly openBankItems: number
}

/**
 * The rest of the case beyond wage, commute and the catalogue: pension, rental and capital
 * totals, other income, household costs and the deadlines. Amounts and counts only, never a
 * name, an address or an identifier; null means not entered.
 */
export interface CaseFurtherFacts {
  /** How many interview questions of this year have an answer: 0 means nothing was started. */
  readonly answeredQuestions: number
  /** Whether the user said how they are assessed (single or jointly), not just the default. */
  readonly filingStatusAnswered: boolean
  readonly singleParent: boolean
  readonly pension: { readonly kind: string | null; readonly annualEur: number | null } | null
  readonly rentals: { readonly rentEur: number | null; readonly expensesEur: number | null; readonly loanInterestEur: number | null }
  readonly capital: { readonly withheldTaxCent: Cents | null; readonly saverAllowanceUsedCent: Cents | null; readonly depot: string | null }
  readonly sideJobGrossEur: number | null
  readonly wageReplacementEur: number | null
  readonly severanceEur: number | null
  readonly healthCostsEur: number | null
  readonly householdServicesEur: number | null
  /** Leave as entered in the Arbeitstage mask; null without the mask, so the owl never calls them missing when they are not. */
  readonly leave?: { readonly vacationDays: number; readonly sickDays: number } | null | undefined
  /** The statutory and the voluntary filing deadline (ISO dates), where the year is supported. */
  readonly returnStatus?: 'filed' | 'assessed'
  readonly filingDeadline: string | null
  readonly voluntaryFilingDeadline: string | null
  /** What the printout still needs, in words (empty when it is complete; absent where the year has no forms). */
  readonly printoutGaps?: readonly string[] | undefined
  /**
   * The fields that would close those gaps, per person, child or object, and whether the owl may
   * prepare each (ADR-0091, Nachtrag). Field names and neutral record names only.
   */
  readonly printoutPlan?: PrintoutGapPlan | undefined
  /** The stored Belege of the year as the Belege inbox shows them: kind, dates, status, holder role; never a file name. */
  readonly receiptInbox?: ReceiptInboxFacts | undefined
}

/** One stored Beleg for the owl: no file name, no free text, no name; the holder is only a role. */
export interface ReceiptInboxItem {
  /** The Beleg kind (Lohnausweis, Krankenkasse, …); null while unclassified. */
  readonly kind: string | null
  readonly belegdatum: string | null
  readonly zahlungsdatum: string | null
  readonly assignment: 'zugeordnet' | 'vorgeschlagen' | 'ungebunden' | 'konflikt'
  /** The confirmed year (zugeordnet, konflikt) or the suggested one (vorgeschlagen). */
  readonly year: number | null
  readonly holder: 'A' | 'B' | 'kind' | null
  /** Whether a value from this Beleg is in the return, waits as a draft, or nothing was taken from it yet. */
  readonly values: 'uebernommen' | 'entwurf-offen' | 'keine'
}

export interface ReceiptInboxFacts {
  readonly items: readonly ReceiptInboxItem[]
  /** How many Belege are relevant to the year; larger than `items` when the list was cut. */
  readonly total: number
  readonly truncated: boolean
}

/**
 * How long one chat message to the owl may be, in characters. One constant for the API validation,
 * the OpenAPI description and the composer, so the app can say why a message is refused before it is sent.
 */
export const ADVISOR_MESSAGE_MAX_CHARS = 8000
