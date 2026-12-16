import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsInt, IsOptional } from 'class-validator'

/** One Bescheid figure's honest capture state. */
export class AssessmentFieldDto {
  @ApiProperty({ type: String, description: 'The machine field id (BescheidFeld).' })
  id!: string

  @ApiProperty({ enum: ['erfasst', 'offen', 'unklar'], description: 'The field’s capture state.' })
  kind!: 'erfasst' | 'offen' | 'unklar'

  @ApiPropertyOptional({ ...moneyCount('cent'),
    example: 50000,
    description: 'The amount at the precision of the notice (credit, settlement, solidarity surcharge and church tax allow cents) — present only when kind === "erfasst" (erstattung may be negative).',
  })
  value?: number
}

/** The PUT body for one figure. */
export class PutAssessmentFieldDto {
  @ApiProperty({ enum: ['erfasst', 'offen', 'unklar'], description: 'The field’s capture state.' })
  @IsIn(['erfasst', 'offen', 'unklar'])
  kind!: 'erfasst' | 'offen' | 'unklar'

  @ApiPropertyOptional({ ...moneyCount('cent'),
    example: 50000,
    description: 'The amount at the precision of the notice (credit, settlement, solidarity surcharge and church tax allow cents) — present only when kind === "erfasst". Sign/validity per field is validated via @steuereule/core (erstattung may be negative).',
  })
  @IsOptional()
  @IsInt()
  value?: number
}
