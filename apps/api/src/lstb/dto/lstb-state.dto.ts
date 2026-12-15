import type { Cents } from '@steuereule/core'
import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { LstbConflictDto } from './lstb-conflict.dto.js'

/** The derived LStB mask state. */
export class LstbStatusDto {
  @ApiProperty({ type: String, enum: ['unvollstaendig', 'widerspruch', 'vollstaendig'], example: 'unvollstaendig' })
  kind!: 'unvollstaendig' | 'widerspruch' | 'vollstaendig'

  @ApiPropertyOptional({ type: [String], description: 'Fields not yet reached (only when kind is unvollstaendig).' })
  open?: string[]

  @ApiPropertyOptional({ type: [String], description: 'Fields looked at but unreadable (only when kind is unvollstaendig).' })
  unclear?: string[]

  @ApiPropertyOptional({ type: [LstbConflictDto], description: 'The named contradictions (only when kind is widerspruch).' })
  conflicts?: LstbConflictDto[]

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: 'Bruttoarbeitslohn, euros with cents (only when kind is vollstaendig).' })
  bruttoarbeitslohn?: Cents

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: 'Einbehaltene Lohnsteuer, euros with cents (only when kind is vollstaendig).' })
  lohnsteuer?: Cents

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: 'SV-Arbeitnehmeranteil, euros with cents (only when kind is vollstaendig).' })
  sozialversicherung?: Cents
}
