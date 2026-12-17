import type { Cents } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsInt, IsOptional, Min } from 'class-validator'

/** One Kapital field's honest capture state. */
export class CapitalFieldDto {
  @ApiProperty({ enum: ['erfasst', 'offen', 'unklar'], description: 'The field’s capture state.' })
  kind!: 'erfasst' | 'offen' | 'unklar'

  @ApiPropertyOptional({ ...moneyCount('cent'),
    example: 2500,
    description: 'The value — present only when kind === "erfasst" (validated via @steuereule/core).',
  })
  value?: Cents
}

/** The PUT body for the Kapitalerträge field. */
export class PutCapitalFieldDto {
  @ApiProperty({ enum: ['erfasst', 'offen', 'unklar'], description: 'The field’s capture state.' })
  @IsIn(['erfasst', 'offen', 'unklar'])
  kind!: 'erfasst' | 'offen' | 'unklar'

  @ApiPropertyOptional({ ...moneyCount('cent'),
    example: 2500,
    description: 'The value — present only when kind === "erfasst" (validated via @steuereule/core).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  value?: Cents
}

/** The PUT body for the depot owner (ADR-0054). */
export class PutCapitalOwnerDto {
  @ApiProperty({ enum: ['A', 'B', 'gemeinsam'], description: 'Person A, Person B, or a joint account split half and half.' })
  @IsIn(['A', 'B', 'gemeinsam'])
  inhaber!: 'A' | 'B' | 'gemeinsam'
}
