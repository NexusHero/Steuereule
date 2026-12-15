import type { Cents } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, ArrayMinSize, IsArray, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength, ValidateNested, registerDecorator } from 'class-validator'
import { AdvisorActionProposalDto, AdvisorChatMessageDto } from '../../common/dto/advisor-chat-message.dto.js'

/** Taking, undoing and dismissing the owl’s drafts, one or several at once. */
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

  @ApiPropertyOptional({ type: String, description: 'Reviewed journal entry for a single pending booking only. The original book and source remain fixed.' })
  @IsOptional()
  @IsString()
  @MaxLength(8000)
  reviewedBooking?: string | undefined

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

export class BatchPreviewDto {
  @ApiProperty({ type: String })
  kind!: string

  @ApiPropertyOptional({ ...moneyCount('cent') })
  from?: Cents

  @ApiPropertyOptional({ ...moneyCount('cent') })
  to?: Cents

  @ApiPropertyOptional({ type: String })
  hint?: string
}
