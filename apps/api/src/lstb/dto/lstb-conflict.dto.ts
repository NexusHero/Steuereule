import type { Cents } from '@steuereule/core'
import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class LstbConflictDto {
  @ApiProperty({
    type: String,
    enum: ['lohnsteuer-uebersteigt-brutto', 'sozialversicherung-uebersteigt-brutto'],
    example: 'lohnsteuer-uebersteigt-brutto',
  })
  kind!: 'lohnsteuer-uebersteigt-brutto' | 'sozialversicherung-uebersteigt-brutto'

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: 'The einbehaltene Lohnsteuer (only when art is lohnsteuer-uebersteigt-brutto).' })
  lohnsteuer?: Cents

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: 'The Bruttoarbeitslohn (both arts).' })
  bruttoarbeitslohn?: Cents

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: 'The SV-Arbeitnehmeranteil (only when art is sozialversicherung-uebersteigt-brutto).' })
  sozialversicherung?: Cents
}
