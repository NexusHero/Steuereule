import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator'
import {
  ADVISOR_DEPTHS,
  type AdvisorDepth,
  ADVISOR_FEEDBACK_RATINGS,
  ADVISOR_SKILL_IDS,
  ADVISOR_FEEDBACK_REASONS,
  ADVISOR_MESSAGE_MAX_CHARS,
  ADVISOR_QUICK_ACTIONS,
  SCREENS,
  type AdvisorFeedbackRating,
  type AdvisorFeedbackReason,
  type AdvisorQuickAction,
  type AdvisorSkillId,
  type Screen,
} from '@steuereule/core'
import { AdvisorChatMessageDto } from '../../common/dto/advisor-chat-message.dto.js'

/** Sending a message to the owl, stopping its answer and rating it. */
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

export class StopAdvisorRunResponseDto {
  @ApiProperty({ type: Boolean, description: 'false when the run had already ended.' })
  stopped!: boolean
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
