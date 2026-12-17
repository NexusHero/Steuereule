import type { Cents } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { IsInt, IsOptional, Min } from 'class-validator'

/** Church tax withheld per LStB (Zeilen 6 und 7, ADR-0063). Both optional: null = not entered. */
export class LstbChurchTaxDto {
  @ApiProperty({ ...moneyCount('cent'), nullable: true, example: 540, description: 'Zeile 6: einbehaltene Kirchensteuer des Arbeitnehmers, Euro mit Cent.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  kirchensteuer!: Cents | null

  @ApiProperty({ ...moneyCount('cent'), nullable: true, example: null, description: 'Zeile 7: Kirchensteuer des Ehegatten (nur konfessionsverschiedene Ehe), Euro mit Cent.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  kirchensteuerEhegatte!: Cents | null
}
