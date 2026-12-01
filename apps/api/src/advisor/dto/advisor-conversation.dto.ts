import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { ADVISOR_MODEL_PROVIDERS, type AdvisorModelProvider, type AdvisorContextLevel } from '@steuereule/core'

/** The conversations of the owl: list, rename, clear, search, the chosen model and the context gauge. */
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
