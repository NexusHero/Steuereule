import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { IsNumber, IsOptional, Min } from 'class-validator'

/** Church tax withheld per LStB (Zeilen 6 und 7, ADR-0063). Both optional: null = not entered. */
export class LstbChurchTaxDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, example: 540, description: 'Zeile 6: einbehaltene Kirchensteuer des Arbeitnehmers, Euro mit Cent.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  kirchensteuer!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, example: null, description: 'Zeile 7: Kirchensteuer des Ehegatten (nur konfessionsverschiedene Ehe), Euro mit Cent.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  kirchensteuerEhegatte!: number | null
}
