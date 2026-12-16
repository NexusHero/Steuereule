import type { StoredDraft, StoredMeta, StoredNotice, StoredPaths } from '../draft-money.js'
import { moneyCount, moneyUnit } from '../money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  ADVISOR_FEEDBACK_RATINGS,
  ADVISOR_FEEDBACK_REASONS,
  ADVISOR_MESSAGE_STATUSES,
  SCREENS,
  type AdvisorFeedbackRating,
  type AdvisorFeedbackReason,
  type AdvisorMessageFeedback,
  type AdvisorMessageStatus,
  type Cents,
  type MarkedValue,
  type AdvisorActionStatus,
  type AdvisorChatMessageView,
  type AdvisorLstbScanMeta,
  type AdvisorAnswerNoticeKind,
  type AdvisorEffectKind,
  type AdvisorModelFailure,
  type AdvisorModelFailureReason,
  type AdvisorNoteChange,
  type AdvisorNoteChangeKind,
  type MaskedSpan,
  type AdvisorNotStaged,
  type AdvisorQuestionRound,
  type AdvisorQuestionKind,
  ADVISOR_QUESTION_KINDS,
  type AdvisorRoundQuestion,
  type LstbExtractedFieldStatus,
  type LstbFieldReason,
  type OwlSourceId,
  type Screen,
  ADVISOR_THOUGHT_STEP_KINDS,
  type AdvisorThoughtStep,
  type AdvisorThoughtStepKind,
} from '@steuereule/core'

/**
 * The owl's chat message as the API returns it, with its drafts and meta. Shared by the advisor and by the
 * modules that stage drafts from documents (receipt, the scanners), so none of them imports the advisor.
 */

/** The legal sources a draft may name (core `OwlSourceId`), as the OpenAPI enum. */
export const OWL_SOURCE_IDS: readonly OwlSourceId[] = [
  'estg-4-5-6c',
  'estg-9-1',
  'estg-3c-1',
  'estg-9-1-4a',
  'estg-9-1-6',
  'estg-9-4a',
  'estg-9-6',
  'estg-10b',
  'estg-10-1-5',
  'estg-35a',
  'estg-10-1-3',
  'estg-33',
  'ao-355',
  'estg-22a',
  'estg-45a',
  'estg-37',
]

/** One summand of a scanned value: the certificate line and the amount printed there (#444). */
export class CalculationTermDto {
  @ApiProperty({ type: String, example: '23a' })
  line!: string

  @ApiProperty({ ...moneyCount('cent'), example: 5051.76 })
  amount!: Cents
}

export class AdvisorActionProposalDto implements StoredDraft {
  @ApiProperty({ type: String, example: 'act-1730970000' })
  actionId!: string

  @ApiProperty({
    type: String,
    enum: ['pending', 'applied', 'dismissed', 'superseded', 'undone'],
    example: 'pending',
  })
  status!: AdvisorActionStatus

  @ApiProperty({ type: String, enum: SCREENS, example: 'interview' })
  screen!: Screen

  @ApiProperty({ type: String, example: 'spenden-betrag' })
  field!: string

  @ApiPropertyOptional({ type: String, nullable: true, example: null })
  instance!: string | null

  @ApiPropertyOptional({
    type: String,
    enum: ['A', 'B'],
    example: 'B',
    description: 'Whose fields the draft writes in a joint return (ADR-0073): B is the spouse whose figures the user records. Absent means the user.',
  })
  person?: 'A' | 'B' | undefined

  @ApiPropertyOptional({ ...moneyUnit('companions'), type: Object, additionalProperties: { type: 'string' } })
  companionFields?: StoredDraft['companionFields'] | undefined

  @ApiPropertyOptional({
    type: String,
    example: 'act-1730970000',
    description: 'Drafts sharing this group are alternatives (the two paths of a comparison): apply one, never several together.',
  })
  alternativeGroup?: string | undefined

  @ApiPropertyOptional({
    type: String,
    enum: ['add', 'replace'],
    example: 'add',
    description: 'A document amount where the field already holds one from another source (ADR-0092): `add` puts it on top (a second employer), `replace` corrects what is there. The two are alternatives.',
  })
  combination?: 'add' | 'replace' | undefined

  @ApiPropertyOptional({ ...moneyUnit('companions'),
    type: Object,
    additionalProperties: { type: 'string', nullable: true },
    description: 'Raw values of the companion fields when the draft was created (stale-check baseline).',
  })
  companionExpectedValues?: StoredDraft['companionExpectedValues'] | undefined

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'When the draft was last applied.' })
  appliedAt?: string | undefined

  @ApiPropertyOptional({ type: String, format: 'date-time', description: 'When the applied draft was last undone.' })
  undoneAt?: string | undefined

  @ApiPropertyOptional({ type: [String], description: 'Applied alternatives that must be undone before this draft is available again.' })
  supersededBy?: readonly string[] | undefined

  @ApiProperty({ type: String, example: 'Spenden & Zuwendungen (Sonderausgaben)' })
  label!: string

  @ApiPropertyOptional({ ...moneyUnit('display'), type: String, nullable: true, example: '0 €' })
  previousValue!: MarkedValue

  @ApiPropertyOptional({ ...moneyUnit('catalog'), type: String, nullable: true, example: '0' })
  expectedPreviousValue?: MarkedValue | undefined

  @ApiProperty({ ...moneyUnit('catalog'), type: String, example: '250' })
  newValue!: NonNullable<MarkedValue>

  @ApiProperty({ ...moneyCount('cent'), example: 840 })
  beforeRefundEur!: Cents

  @ApiProperty({ ...moneyCount('cent'), example: 925 })
  afterRefundEur!: Cents

  @ApiProperty({ ...moneyCount('cent'), example: 85 })
  deltaEur!: Cents

  @ApiPropertyOptional({
    type: String,
    enum: ['computed', 'not-computable'],
    description: 'computed: the three euro figures come from the app\'s own estimate. not-computable: there is no figure, see effectHint. Absent: approximation.',
  })
  effect?: AdvisorEffectKind | undefined

  @ApiPropertyOptional({ type: String, description: 'Why the effect cannot be put in euros yet.' })
  effectHint?: string | undefined

  @ApiProperty({ type: String, example: 'Sonderausgabenabzug nach § 10b EStG.' })
  reason!: string

  @ApiProperty({ type: String, enum: OWL_SOURCE_IDS, example: 'estg-10b' })
  sourceId!: OwlSourceId

  @ApiPropertyOptional({ type: String, example: '§ 10b EStG' })
  paragraph?: string | undefined

  @ApiPropertyOptional({ type: String, example: 'beleg-123' })
  receiptId?: string | undefined

  @ApiPropertyOptional({ type: String, enum: ['ok', 'pruefen'], example: 'ok' })
  confidenceStatus?: LstbExtractedFieldStatus | undefined

  @ApiPropertyOptional({ type: [String], example: ['3'] })
  sourceLines?: readonly string[] | undefined

  @ApiPropertyOptional({ type: () => [CalculationTermDto] })
  calculation?: readonly CalculationTermDto[] | undefined

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    enum: ['missing', 'unreadable', 'plausibility_conflict', 'partial_sv_lines', 'llm_suggested', 'ocr_source', 'empty_line'],
    example: null,
  })
  fieldReason?: LstbFieldReason | null | undefined
}

export class AdvisorMaxPathProposalDto extends AdvisorActionProposalDto {
  @ApiProperty({
    type: String,
    example: 'Nachweis-Hinweis: Das Finanzamt kann eine kurze Bestätigung des Arbeitgebers anfordern.',
  })
  evidenceHint!: string
}

export class AdvisorTwoPathsProposalDto implements StoredPaths {
  @ApiProperty({ type: String, example: 'Zwei-Wege-Empfehlung: Homeoffice & Arbeitszimmer' })
  title!: string

  @ApiProperty({ type: AdvisorActionProposalDto })
  safePath!: AdvisorActionProposalDto

  @ApiProperty({ type: AdvisorMaxPathProposalDto })
  maxPath!: AdvisorMaxPathProposalDto

  @ApiProperty({ type: String, enum: OWL_SOURCE_IDS, example: 'estg-4-5-6c' })
  sourceId!: OwlSourceId
}

export class AdvisorLstbScanMetaDto implements AdvisorLstbScanMeta {
  @ApiProperty({ type: String, nullable: true, example: 'beleg-123' })
  receiptId!: string | null

  @ApiProperty({ type: String, enum: ['deterministic', 'llm_text_fallback'], example: 'deterministic' })
  stage!: 'deterministic' | 'llm_text_fallback'

  @ApiProperty({ type: Number, nullable: true, example: 2025 })
  taxYearOnDocument!: number | null

  @ApiPropertyOptional({ type: String, enum: ['A', 'B'], example: 'A' })
  person?: 'A' | 'B' | undefined

  @ApiProperty({ type: [String], example: ['act-1', 'act-2', 'act-3'] })
  actionIds!: readonly string[]
}

export class AdvisorAnswerNoticeDto implements StoredNotice {
  @ApiProperty({ type: String, enum: ['unbacked-amount', 'claims-write', 'nothing-prepared', 'invented-source', 'out-of-scope'] })
  kind!: AdvisorAnswerNoticeKind

  @ApiProperty({ type: String, example: 'Die Eule trägt nichts selbst ein.' })
  text!: string

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: 'array', items: { type: 'integer' }, description: 'For unbacked-amount: the amounts the app did not work out.' })
  amounts?: readonly Cents[] | undefined
}

export class AdvisorNoteChangeDto implements AdvisorNoteChange {
  @ApiProperty({ type: String, enum: ['added', 'replaced', 'removed'] })
  kind!: AdvisorNoteChangeKind

  @ApiPropertyOptional({ type: String })
  noteId?: string | undefined

  @ApiProperty({ type: String, description: 'The text after the change; for a removed note, the text that went.' })
  text!: string

  @ApiPropertyOptional({ type: String, description: 'What a replaced note said before.' })
  previousText?: string | undefined

  @ApiPropertyOptional({ type: Boolean, description: 'True once the user took the change back.' })
  undone?: true | undefined
}

export class AdvisorModelFailureDto implements AdvisorModelFailure {
  @ApiProperty({ type: String, enum: ['not-configured', 'billing', 'quota', 'unavailable', 'timeout', 'network', 'blocked', 'unknown'] })
  reason!: AdvisorModelFailureReason

  @ApiPropertyOptional({ type: String, description: 'Provider and HTTP status, e.g. "Gemini · HTTP 429". Never message text.' })
  detail?: string | undefined
}

export class AdvisorNotStagedDto implements AdvisorNotStaged {
  @ApiProperty({ type: String, example: 'Mieteinnahmen' })
  label!: string

  @ApiProperty({ type: String, example: 'Es gibt noch kein Vermietungsobjekt.' })
  reason!: string

  @ApiPropertyOptional({ type: String, description: 'The mask where the user can enter it by hand.', example: 'vermietung' })
  screen?: Screen | undefined
}

export class AdvisorRoundQuestionDto implements AdvisorRoundQuestion {
  @ApiProperty({ type: String })
  text!: string

  @ApiProperty({ type: [String] })
  options!: readonly string[]

  @ApiPropertyOptional({ type: String, enum: ADVISOR_QUESTION_KINDS, description: '`fact` gets no recommendation; `decision` does, with a reason. Missing on older rounds: read as fact.' })
  kind?: AdvisorQuestionKind | undefined

  @ApiPropertyOptional({ type: Boolean, description: 'More than one answer may be ticked.' })
  multiple?: boolean | undefined

  @ApiPropertyOptional({ type: String, description: 'The owl\'s pick, only on a decision.' })
  recommended?: string | undefined

  @ApiPropertyOptional({ type: String, description: 'Why she recommends it, one short sentence.' })
  reason?: string | undefined
}

export class AdvisorQuestionRoundDto implements AdvisorQuestionRound {
  @ApiProperty({ type: () => [AdvisorRoundQuestionDto] })
  questions!: readonly AdvisorRoundQuestionDto[]
}

export class AdvisorThoughtStepDto implements AdvisorThoughtStep {
  @ApiProperty({ type: String, enum: ADVISOR_THOUGHT_STEP_KINDS })
  kind!: AdvisorThoughtStepKind

  @ApiProperty({ type: String, example: 'Prüfe EStG-Paragraph …' })
  label!: string

  @ApiPropertyOptional({ type: String, description: 'The tool that ran, for its icon; only on tool steps.' })
  tool?: string | undefined

  @ApiPropertyOptional({ type: String, example: '§ 4 Abs. 5 Nr. 6c EStG', description: 'What the tool found, without personal data.' })
  result?: string | undefined

  @ApiPropertyOptional({ type: Boolean, description: 'False when the tool refused.' })
  ok?: boolean | undefined
}

export class AdvisorOpeningMarkerDto {
  @ApiProperty({ type: String, description: 'Fingerprint of what the owl knew about the year when it opened (ADR-0067 §11).' })
  fingerprint!: string

  @ApiProperty({ type: String, enum: ['partial', 'ready'] })
  stage!: 'partial' | 'ready'
}

export class MaskedSpanDto implements MaskedSpan {
  @ApiProperty({ type: Number, example: 15, description: 'First character of the range in the message as the user wrote it.' })
  start!: number

  @ApiProperty({ type: Number, example: 42, description: 'One past its last character.' })
  end!: number

  @ApiProperty({ type: String, example: '[IBAN-GESCHÜTZT]', description: 'What the model read in its place.' })
  as!: string
}

export class AdvisorMessageMetaDto implements StoredMeta {
  @ApiPropertyOptional({ type: () => [MaskedSpanDto], description: 'On a user message: where its text was changed before the model read it, because the consent to personal data was missing (ADR-0091).' })
  masked?: readonly MaskedSpanDto[] | undefined

  @ApiPropertyOptional({ type: () => AdvisorOpeningMarkerDto, description: 'Both messages of an opening carry it; the user message is a hidden placeholder.' })
  opening?: AdvisorOpeningMarkerDto | undefined

  @ApiPropertyOptional({ type: [String] })
  choices?: readonly string[] | undefined

  @ApiPropertyOptional({ type: [String], description: 'Steps the owl reported while working on this answer (#476).' })
  steps?: readonly string[] | undefined

  @ApiPropertyOptional({
    type: () => [AdvisorThoughtStepDto],
    description: 'The steps with their kind and what each tool found; replaces steps on new answers.',
  })
  thoughtSteps?: readonly AdvisorThoughtStepDto[] | undefined

  @ApiPropertyOptional({
    type: () => [AdvisorNotStagedDto],
    description: 'Drafts the owl tried to prepare in this answer and could not, with the reason (ADR-0066).',
  })
  notStaged?: readonly AdvisorNotStagedDto[] | undefined

  @ApiPropertyOptional({
    type: () => [AdvisorAnswerNoticeDto],
    description: 'What the check of the finished answer found: a figure the app did not compute, a claim to have written something, an unknown source (ADR-0066).',
  })
  notices?: readonly AdvisorAnswerNoticeDto[] | undefined

  @ApiPropertyOptional({
    type: () => [AdvisorNoteChangeDto],
    description: 'What the owl changed in the project notes in this answer; each change can be undone (#481).',
  })
  noteChanges?: readonly AdvisorNoteChangeDto[] | undefined

  @ApiPropertyOptional({ type: [String], description: 'Additions to the description of the situation the owl suggests; taken over with a tap (#501).' })
  situationSuggestions?: readonly string[] | undefined

  @ApiPropertyOptional({ type: () => AdvisorQuestionRoundDto, description: 'A round of questions with answers to tap, from the interview skill (#495).' })
  questionRound?: AdvisorQuestionRoundDto | undefined

  @ApiPropertyOptional({ type: Boolean, description: 'Turbo mode: the owl applied the drafts of this answer itself; each can be undone.' })
  turbo?: true | undefined

  @ApiPropertyOptional({
    type: Boolean,
    description: 'The owl needed personal data or the user wrote some, without consent to personal data going to the model: the chat shows the consent card (ADR-0091).',
  })
  personalDataConsentRequest?: true | undefined

  @ApiPropertyOptional({
    type: () => AdvisorModelFailureDto,
    description: 'Why the language model did not answer this turn, when it did not (#487): the answer then comes from fixed rules or is missing.',
  })
  modelFailure?: AdvisorModelFailureDto | undefined

  @ApiPropertyOptional({ type: AdvisorActionProposalDto })
  action?: AdvisorActionProposalDto | undefined

  @ApiPropertyOptional({ type: [AdvisorActionProposalDto] })
  actions?: readonly AdvisorActionProposalDto[] | undefined

  @ApiPropertyOptional({ type: AdvisorLstbScanMetaDto })
  lstbScan?: AdvisorLstbScanMetaDto | undefined

  @ApiPropertyOptional({ type: AdvisorTwoPathsProposalDto })
  twoPaths?: AdvisorTwoPathsProposalDto | undefined

  @ApiPropertyOptional({ type: [String], enum: OWL_SOURCE_IDS })
  sources?: readonly OwlSourceId[] | undefined
}

export class AdvisorMessageFeedbackDto implements AdvisorMessageFeedback {
  @ApiProperty({ type: String, enum: ADVISOR_FEEDBACK_RATINGS })
  rating!: AdvisorFeedbackRating

  @ApiPropertyOptional({ type: String, enum: ADVISOR_FEEDBACK_REASONS })
  reason?: AdvisorFeedbackReason | undefined
}

export class AdvisorChatMessageDto implements Omit<AdvisorChatMessageView, 'meta'> {
  @ApiProperty({ type: String, example: 'msg-123' })
  id!: string

  @ApiProperty({ type: String, enum: ['user', 'assistant'], example: 'assistant' })
  role!: 'user' | 'assistant'

  @ApiProperty({ type: String, example: 'Ich habe deine Akte 2025 geprüft.' })
  content!: string

  @ApiPropertyOptional({ type: AdvisorMessageMetaDto, nullable: true })
  meta!: AdvisorMessageMetaDto | null

  @ApiProperty({ type: String, example: '2026-11-07T09:00:00.000Z' })
  createdAt!: string

  @ApiPropertyOptional({
    type: String,
    enum: ADVISOR_MESSAGE_STATUSES,
    description: 'Lifecycle of the message (#476). An aborted or failed answer keeps its partial text and carries no proposal.',
  })
  status?: AdvisorMessageStatus | undefined

  @ApiPropertyOptional({ type: String, description: 'Reasoning summary of the provider; considerations of the model, not advice.' })
  reasoning?: string | undefined

  @ApiPropertyOptional({ type: () => AdvisorMessageFeedbackDto, nullable: true })
  feedback?: AdvisorMessageFeedbackDto | null | undefined

  @ApiPropertyOptional({ type: String, description: 'Present while status is streaming: the run to re-attach to.' })
  runId?: string | undefined

  @ApiPropertyOptional({ type: Number, description: 'How long the owl worked on a finished answer, in milliseconds.' })
  durationMs?: number | undefined
}
