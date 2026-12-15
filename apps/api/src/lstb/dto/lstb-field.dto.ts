import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsNumber, IsOptional, Min } from 'class-validator'

/** One field's honest capture state. */
export class LstbFieldDto {
  @ApiProperty({ enum: ['erfasst', 'offen', 'unklar'], description: 'The field’s capture state.' })
  @IsIn(['erfasst', 'offen', 'unklar'])
  kind!: 'erfasst' | 'offen' | 'unklar'

  @ApiPropertyOptional({ ...moneyUnit('cent'),
    type: Number,
    example: 50000,
    description: 'The amount (gross wage in whole euros, withheld wage tax and insurance contributions in euros with cents) — present only when kind === "erfasst" (validated in the service via @steuereule/core).',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  value?: number
}
