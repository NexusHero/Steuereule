import { MAX_PREVIEW_RENT_EUR, WHOLE_EURO, type Cents } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsInt, IsString, IsDivisibleBy, Max, Min, Length, ValidateIf } from 'class-validator'

/** One proposed correction. No personal data in URLs or access logs. */
export class EstimatePreviewDto {
  @ApiProperty({ enum: ['A', 'B'] })
  @IsIn(['A', 'B'])
  person!: 'A' | 'B'

  @ApiProperty({ type: 'integer', required: false })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(366)
  travelDays?: number

  @ApiProperty({ type: Boolean, required: false })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  secondWay?: boolean

  @ApiProperty({ type: Boolean, required: false })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  included?: boolean

  @ApiProperty({ type: String, required: false })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, 128)
  propertyId?: string

  @ApiProperty({ ...moneyCount('cent'), required: false })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_PREVIEW_RENT_EUR * WHOLE_EURO)
  @IsDivisibleBy(WHOLE_EURO)
  annualRent?: Cents
}
