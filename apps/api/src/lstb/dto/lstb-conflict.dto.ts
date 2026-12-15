import type { Cents } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

export class LstbConflictDto {
  @ApiProperty({
    type: String,
    enum: ['lohnsteuer-uebersteigt-brutto', 'sozialversicherung-uebersteigt-brutto'],
    example: 'lohnsteuer-uebersteigt-brutto',
  })
  kind!: 'lohnsteuer-uebersteigt-brutto' | 'sozialversicherung-uebersteigt-brutto'

  @ApiPropertyOptional({ ...moneyCount('cent'), description: 'The einbehaltene Lohnsteuer (only when art is lohnsteuer-uebersteigt-brutto).' })
  lohnsteuer?: Cents

  @ApiPropertyOptional({ ...moneyCount('cent'), description: 'The Bruttoarbeitslohn (both arts).' })
  bruttoarbeitslohn?: Cents

  @ApiPropertyOptional({ ...moneyCount('cent'), description: 'The SV-Arbeitnehmeranteil (only when art is sozialversicherung-uebersteigt-brutto).' })
  sozialversicherung?: Cents
}
