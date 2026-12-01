import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateIf, ValidateNested, registerDecorator } from 'class-validator'
import {
  ADVISOR_DEPTHS,
  ADVISOR_MODEL_PROVIDERS,
  type AdvisorDepth,
  type AdvisorModelProvider,
  ADVISOR_FEEDBACK_RATINGS,
  ADVISOR_SKILL_IDS,
  ADVISOR_FEEDBACK_REASONS,
  ADVISOR_MESSAGE_MAX_CHARS,
  ADVISOR_QUICK_ACTIONS,
  SCREENS,
  type AdvisorFeedbackRating,
  type AdvisorFeedbackReason,
  type AdvisorQuickAction,
  type AdvisorLegalSource,
  type AdvisorContextLevel,
  type AdvisorConnection,
  type AdvisorConnectionState,
  type AdvisorSkillId,
  type OwlSourceId,
  type Screen,
} from '@steuereule/core'
import { OwlCardDto } from '../../owl-mode/dto/owl-mode.dto.js'
import { OWL_SOURCE_IDS, AdvisorActionProposalDto, AdvisorModelFailureDto, AdvisorChatMessageDto } from '../../common/dto/advisor-chat-message.dto.js'

/** At most a handful of provenance keys, each mapped to a short string or null. */
function IsAcknowledgedValueMap(): PropertyDecorator {
  return (target, propertyName) => {
    registerDecorator({
      name: 'isAcknowledgedValueMap',
      target: target.constructor,
      propertyName: String(propertyName),
      options: { message: 'acknowledgedCurrentValues must map up to 10 field keys to a string (max. 200) or null.' },
      validator: {
        validate(value: unknown): boolean {
          if (value === undefined) return true
          if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
          const entries = Object.entries(value as Record<string, unknown>)
          return (
            entries.length <= 10 &&
            entries.every(([key, v]) => key.length <= 120 && (v === null || (typeof v === 'string' && v.length <= 200)))
          )
        },
      },
    })
  }
}

export class AdvisorLegalSourceDto implements AdvisorLegalSource {
  @ApiProperty({ type: String, enum: OWL_SOURCE_IDS, example: 'estg-9-1-4a' })
  sourceId!: OwlSourceId

  @ApiProperty({ type: String, example: '§ 9 Abs. 1 Nr. 4a EStG' })
  paragraph!: string

  @ApiProperty({ type: String, example: 'Reise- und Fahrtkosten bei Auswärtstätigkeit' })
  title!: string

  @ApiProperty({ type: String, example: 'Fahrten zu einer Fortbildungsstätte sind mit 0,30 € pro gefahrenem Kilometer absetzbar.' })
  summary!: string

  @ApiProperty({ type: String, example: '01.01.2025' })
  legalStatusDate!: string

  @ApiProperty({ type: String, example: 'https://www.gesetze-im-internet.de/estg/__9.html' })
  url!: string
}

export class AdvisorConnectionDto implements AdvisorConnection {
  @ApiProperty({ type: String, enum: ['connected', 'degraded', 'unavailable', 'rules-only'] })
  state!: AdvisorConnectionState

  @ApiProperty({ type: String, nullable: true, example: 'Gemini' })
  provider!: string | null

  @ApiProperty({ type: String, nullable: true, example: 'gemini-3.8-flash' })
  model!: string | null

  @ApiPropertyOptional({ type: () => AdvisorModelFailureDto, description: 'Why it is not connected, or only degraded.' })
  failure?: AdvisorModelFailureDto | undefined

  @ApiProperty({ type: String, format: 'date-time' })
  checkedAt!: string
}

export class AdvisorOpeningLastDto {
  @ApiProperty({ type: String })
  conversationId!: string

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string
}

export class AdvisorOpeningStateDto {
  @ApiProperty({ type: String, enum: ['empty', 'partial', 'ready'], description: 'What the app knows about the year: nothing, not enough for an analysis, or enough.' })
  stage!: 'empty' | 'partial' | 'ready'

  @ApiProperty({ type: Boolean, description: 'True when a new conversation should open with the owl speaking first: something is entered and it changed since the last opening.' })
  shouldOpen!: boolean

  @ApiPropertyOptional({ type: () => AdvisorOpeningLastDto, nullable: true, description: 'The last opening of this year, to link to when nothing changed.' })
  lastOpening!: AdvisorOpeningLastDto | null
}

export class SetAdvisorFeedbackDto {
  @ApiProperty({ type: String, enum: ADVISOR_FEEDBACK_RATINGS, nullable: true, description: 'null removes the rating.' })
  @ValidateIf((_object, value) => value !== null)
  @IsIn(ADVISOR_FEEDBACK_RATINGS)
  rating!: AdvisorFeedbackRating | null

  @ApiPropertyOptional({ type: String, enum: ADVISOR_FEEDBACK_REASONS, description: 'Only kept with a thumbs down.' })
  @IsOptional()
  @IsIn(ADVISOR_FEEDBACK_REASONS)
  reason?: AdvisorFeedbackReason | undefined
}

export class AdvisorChatModelRefDto {
  @ApiProperty({ type: String, enum: ADVISOR_MODEL_PROVIDERS })
  provider!: AdvisorModelProvider

  @ApiProperty({ type: String, example: 'claude-sonnet-5-5' })
  model!: string
}

export class AdvisorConversationDto {
  @ApiProperty({ type: String })
  id!: string

  @ApiProperty({ type: () => AdvisorChatModelRefDto, nullable: true, description: 'The chat model picked for this conversation (ADR-0096); null = the standard model.' })
  chatModel!: AdvisorChatModelRefDto | null

  @ApiProperty({ type: String, nullable: true, description: 'From the first question; null while nothing has been asked.', example: 'Lohnt sich mein Arbeitsweg?' })
  title!: string | null

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string

  @ApiProperty({ type: String, format: 'date-time' })
  lastUsedAt!: string

  @ApiProperty({ type: Boolean, description: 'An answer is being written in this conversation right now; several conversations can answer at the same time (#503).' })
  answering!: boolean

  @ApiProperty({ type: Boolean, description: 'An answer finished here after the user last had the conversation open: unread, on every device and after a reload.' })
  unread!: boolean
}

export class AdvisorProjectDto {
  @ApiProperty({ type: Number, example: 2025, description: 'The tax year is the project.' })
  taxYear!: number

  @ApiProperty({ type: () => [AdvisorConversationDto], description: 'The conversations of that year, most recently used first.' })
  conversations!: readonly AdvisorConversationDto[]
}

export class AdvisorNoteDto {
  @ApiProperty({ type: String })
  id!: string

  @ApiProperty({ type: String, example: 'Arbeitszimmer geprüft: lohnt sich nicht, weil kein eigener Raum.' })
  text!: string

  @ApiProperty({ type: String, enum: ['owl', 'user'], description: 'Who wrote the current text.' })
  author!: 'owl' | 'user'

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string
}

export class DeleteAdvisorNoteResponseDto {
  @ApiProperty({ type: Boolean })
  deleted!: true
}

export class AdvisorSituationDto {
  @ApiProperty({ type: String, description: 'The user’s own description of the household’s situation; empty while nothing was written (#501).' })
  text!: string

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  updatedAt!: string | null
}

export class SaveAdvisorSituationDto {
  @ApiProperty({ type: String, maxLength: 1500, description: 'Empty clears the description.' })
  @IsString()
  @MaxLength(3000)
  text!: string
}

export class SaveAdvisorNoteDto {
  @ApiProperty({ type: String, maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(400)
  text!: string
}

export class AdvisorSearchHitDto {
  @ApiProperty({ type: String })
  conversationId!: string

  @ApiProperty({ type: String, nullable: true })
  conversationTitle!: string | null

  @ApiPropertyOptional({ type: String, description: 'Absent when only the title of the conversation matched.' })
  messageId?: string | undefined

  @ApiPropertyOptional({ type: String, enum: ['user', 'assistant'] })
  role?: 'user' | 'assistant' | undefined

  @ApiProperty({ type: String, description: 'The matching passage with some text around it.' })
  snippet!: string

  @ApiProperty({ type: String, format: 'date-time' })
  at!: string
}

export class AdvisorContextDto {
  @ApiProperty({ type: Number, description: 'Estimated tokens of the summary so far plus every message since.' })
  usedTokens!: number

  @ApiProperty({ type: Number })
  maxTokens!: number

  @ApiProperty({ type: Number, minimum: 0, maximum: 100 })
  percent!: number

  @ApiProperty({ type: String, enum: ['ok', 'warn', 'full'], description: 'warn: will be summarised soon. full: summarised before the next answer.' })
  level!: AdvisorContextLevel

  @ApiPropertyOptional({ type: String, description: 'What the summarised part of the conversation said.' })
  summary?: string | undefined

  @ApiPropertyOptional({ type: String, description: 'The last message the summary covers; the chat draws its dividing line after it.' })
  summarizedUntilMessageId?: string | undefined

  @ApiProperty({ type: Boolean, description: 'False while there is too little to summarise.' })
  canSummarize!: boolean
}

export class RenameAdvisorConversationDto {
  @ApiProperty({ type: String, example: 'Vermietung Musterstraße' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string
}

export class ClearAdvisorConversationResponseDto {
  @ApiProperty({ type: Number, example: 12 })
  deletedMessages!: number
}

export class StopAdvisorRunResponseDto {
  @ApiProperty({ type: Boolean, description: 'false when the run had already ended.' })
  stopped!: boolean
}

export class AdvisorSessionResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  enabled!: boolean

  @ApiProperty({
    type: String,
    example: 'Hallo! Ich habe deine Akte 2025 durchgesehen. Wollen wir die offenen Punkte gemeinsam durchgehen?',
  })
  greeting!: string

  @ApiProperty({ type: [OwlCardDto] })
  openCards!: readonly OwlCardDto[]

  @ApiProperty({ type: String, description: 'The conversation these messages belong to (#481).' })
  conversationId!: string

  @ApiProperty({ type: () => [AdvisorConversationDto], description: 'Every conversation of this tax year, most recently used first.' })
  conversations!: readonly AdvisorConversationDto[]

  @ApiProperty({ type: () => [AdvisorProjectDto], description: 'Every tax year with its conversations, newest year first; the list of the sidebar (#503).' })
  projects!: readonly AdvisorProjectDto[]

  @ApiProperty({ type: () => AdvisorContextDto, description: 'How full the context of this conversation is (#481).' })
  context!: AdvisorContextDto

  @ApiProperty({ type: () => [AdvisorNoteDto], description: 'The project notes of this tax year; every conversation reads them.' })
  notes!: readonly AdvisorNoteDto[]

  @ApiProperty({ type: () => AdvisorSituationDto, description: 'The user’s own description of the situation; applies in every conversation of every year (#501).' })
  situation!: AdvisorSituationDto

  @ApiProperty({ type: [AdvisorChatMessageDto] })
  messages!: readonly AdvisorChatMessageDto[]

  @ApiProperty({ type: [String] })
  quickChips!: readonly string[]

  @ApiProperty({ type: [AdvisorLegalSourceDto] })
  legalSources!: readonly AdvisorLegalSourceDto[]
}

/** Said in words by the chat, never as „HTTP 400“ (real-data run, finding 5). */
export const ADVISOR_MESSAGE_TOO_LONG_TEXT = `Deine Nachricht ist zu lang (höchstens ${ADVISOR_MESSAGE_MAX_CHARS.toLocaleString('de-DE')} Zeichen). Teile sie bitte auf.`
export const ADVISOR_MESSAGE_EMPTY_TEXT = 'Schreib der Eule bitte eine Nachricht.'

export class SendAdvisorMessageDto {
  @ApiProperty({
    type: String,
    example: 'Ich hatte dieses Jahr eine Fortbildung.',
    maxLength: ADVISOR_MESSAGE_MAX_CHARS,
    description: `The user's message, at most ${ADVISOR_MESSAGE_MAX_CHARS} characters; a longer one is refused with 400 and a German sentence under \`fields[].message\`.`,
  })
  @IsString({ message: ADVISOR_MESSAGE_EMPTY_TEXT })
  @IsNotEmpty({ message: ADVISOR_MESSAGE_EMPTY_TEXT })
  @MaxLength(ADVISOR_MESSAGE_MAX_CHARS, { message: ADVISOR_MESSAGE_TOO_LONG_TEXT })
  message!: string

  @ApiPropertyOptional({ type: String, enum: SCREENS, example: 'interview' })
  @IsOptional()
  @IsString()
  @IsIn(SCREENS)
  activeScreen?: Screen | undefined

  @ApiPropertyOptional({ type: String, enum: ADVISOR_SKILL_IDS, description: 'A skill the user switched on for this message (#495).' })
  @IsOptional()
  @IsIn(ADVISOR_SKILL_IDS)
  skill?: AdvisorSkillId | undefined

  @ApiPropertyOptional({ type: Boolean, description: 'Turbo mode: the owl applies the drafts of this answer itself instead of waiting for a click. Off by default.' })
  @IsOptional()
  @IsBoolean()
  turbo?: boolean | undefined

  @ApiPropertyOptional({ type: Boolean, description: 'The message was spoken and the answer is read aloud (ADR-0115): the owl answers in a few short sentences without lists or headings.' })
  @IsOptional()
  @IsBoolean()
  spoken?: boolean | undefined

  @ApiPropertyOptional({ type: String, enum: ADVISOR_DEPTHS, description: 'Gründlich (the standard) or Max for this one message (ADR-0096).' })
  @IsOptional()
  @IsIn(ADVISOR_DEPTHS)
  depth?: AdvisorDepth | undefined

  @ApiPropertyOptional({
    type: String,
    enum: ADVISOR_QUICK_ACTIONS,
    description: 'Quick start that shapes the turn: forgotten_check always opens with a visible plan (#451).',
  })
  @IsOptional()
  @IsIn(ADVISOR_QUICK_ACTIONS)
  quickAction?: AdvisorQuickAction | undefined

  @ApiPropertyOptional({
    type: String,
    description:
      'Regenerate or edit-and-resend (#451): the id of the latest user message. That turn is replaced; its pending proposals are dismissed, never applied.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  replaceFromMessageId?: string | undefined

  @ApiPropertyOptional({
    type: String,
    description: 'The conversation the question belongs to (#481). Without it: the one used last in this tax year.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  conversationId?: string | undefined
}

export class SendAdvisorMessageResponseDto {
  @ApiProperty({ type: AdvisorChatMessageDto })
  userMessage!: AdvisorChatMessageDto

  @ApiProperty({ type: AdvisorChatMessageDto })
  assistantMessage!: AdvisorChatMessageDto

  @ApiProperty({
    enum: ['langgraph', 'deterministic_fallback'],
    description: 'deterministic_fallback means no model answered; the UI labels the reply as Basis-Modus.',
  })
  mode!: 'langgraph' | 'deterministic_fallback'
}

export class AdvisorActionMutationResponseDto {
  @ApiProperty({ type: AdvisorChatMessageDto })
  message!: AdvisorChatMessageDto

  @ApiProperty({ type: AdvisorActionProposalDto })
  action!: AdvisorActionProposalDto
}

export class ApplyBatchActionItemDto {
  @ApiProperty({ type: String, example: 'act-1730970000' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  actionId!: string

  @ApiPropertyOptional({
    description:
      'Re-baselines fields after a stale conflict: provenance key → the value the field holds now (from the 409 details). The write remains a compare-and-set.',
    type: 'object',
    additionalProperties: { type: 'string', nullable: true },
    example: { 'commute.homeOfficeDays': '40' },
  })
  @IsOptional()
  @IsObject()
  @IsAcknowledgedValueMap()
  acknowledgedCurrentValues?: Record<string, string | null> | undefined
}

export class ApplyBatchActionsDto {
  @ApiProperty({ type: [ApplyBatchActionItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ApplyBatchActionItemDto)
  drafts!: ApplyBatchActionItemDto[]
}

export class ApplyBatchActionsResponseDto {
  @ApiProperty({ type: [AdvisorActionProposalDto] })
  actions!: AdvisorActionProposalDto[]

  @ApiProperty({ type: [AdvisorChatMessageDto] })
  messages!: AdvisorChatMessageDto[]
}

export class SetAdvisorConversationModelDto {
  @ApiPropertyOptional({ type: String, enum: ADVISOR_MODEL_PROVIDERS, nullable: true, description: 'Null together with model: back to the standard model.' })
  @IsOptional()
  @IsIn(ADVISOR_MODEL_PROVIDERS)
  provider?: AdvisorModelProvider | null

  @ApiPropertyOptional({ type: String, nullable: true, example: 'claude-opus-5-5' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[a-z0-9][a-z0-9.-]*$/i)
  model?: string | null
}

export class AdvisorDepthProfileDto {
  @ApiProperty({ type: String, enum: ADVISOR_DEPTHS })
  depth!: AdvisorDepth

  @ApiPropertyOptional({ type: Number, example: 3, description: 'Cost of a median answer relative to the standard model with Gründlich; absent while unknown.' })
  costFactor?: number

  @ApiPropertyOptional({ type: Number, example: 15, description: 'Median wait until the first word, in seconds; absent while unmeasured.' })
  firstWordSeconds?: number

  @ApiProperty({ type: Number, example: 12, description: 'Answers measured; below 5 the setting counts as not measured yet.' })
  samples!: number
}

export class AdvisorModelOptionDto {
  @ApiProperty({ type: String, enum: ADVISOR_MODEL_PROVIDERS })
  provider!: AdvisorModelProvider

  @ApiProperty({ type: String, example: 'claude-sonnet-5-5' })
  model!: string

  @ApiProperty({ type: String, example: 'Claude Sonnet 5.5' })
  label!: string

  @ApiProperty({ type: () => [AdvisorDepthProfileDto], description: 'The depths this model can do; Max only where it thinks deeper than Gründlich.' })
  depths!: readonly AdvisorDepthProfileDto[]
}

export class AdvisorModelsDto {
  @ApiProperty({ type: () => AdvisorChatModelRefDto, nullable: true, description: 'The operator’s standard chat model; null when the chat runs on rules only.' })
  standard!: AdvisorChatModelRefDto | null

  @ApiProperty({ type: () => [AdvisorModelOptionDto], description: 'Chat models of every provider with a key, the standard first.' })
  models!: readonly AdvisorModelOptionDto[]
}
