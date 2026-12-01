import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { ADVISOR_DEPTHS, ADVISOR_MODEL_PROVIDERS, type AdvisorDepth, type AdvisorModelProvider } from '@steuereule/core'
import { AdvisorChatModelRefDto } from './advisor-conversation.dto.js'

/** The chat models the user may pick, with their depths (ADR-0096). */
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
