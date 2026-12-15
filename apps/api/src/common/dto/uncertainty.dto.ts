import { moneyUnit } from '../money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

/** The margin on the wire: `kind` fixes which optional field is present. */
export class UncertaintyDto {
  @ApiProperty({ type: String, enum: ['bestimmt', 'unbestimmt'], example: 'bestimmt' })
  kind!: 'bestimmt' | 'unbestimmt'

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, example: 0, description: 'The computed bound (only when kind === "bestimmt").' })
  upperLimit?: number

  @ApiPropertyOptional({
    type: String,
    enum: ['progressionsvorbehalt-nicht-eingegeben'],
    description: 'Why no bound exists (only when kind === "unbestimmt").',
  })
  reason?: 'progressionsvorbehalt-nicht-eingegeben'
}
