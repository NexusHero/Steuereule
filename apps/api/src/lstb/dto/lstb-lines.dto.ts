import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsDefined, IsObject, ValidateNested, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator'

export class WageColumnDto {
  @ApiProperty({ type: Number, description: 'LStB Z. 3, Cent' })
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  grossCents!: number

  @ApiProperty({ type: Number, description: 'LStB Z. 4, Cent' })
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  wageTaxCents!: number

  @ApiProperty({ type: Number, description: 'LStB Z. 5, Cent' })
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  soliCents!: number

  @ApiPropertyOptional({ type: Number, description: 'LStB Z. 6, Cent' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  churchCents?: number

  @ApiPropertyOptional({ type: Number, description: 'LStB Z. 7, Cent' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  spouseChurchCents?: number
}

/** Certificate amounts are entered per printed column and must reconcile to the recorded annual totals. */
export class WageColumnsDto {
  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  regularClass?: number

  @ApiProperty({ type: WageColumnDto })
  @IsDefined()
  @IsObject()
  @Type(() => WageColumnDto)
  @ValidateNested()
  regular!: WageColumnDto

  @ApiProperty({ type: WageColumnDto })
  @IsDefined()
  @IsObject()
  @Type(() => WageColumnDto)
  @ValidateNested()
  additional!: WageColumnDto
}

const line = (example: number, description: string) => ({ ...moneyUnit('cent'), type: Number, nullable: true, example, description: `${description} Euro mit Cent; weggelassen = unverändert, null = leeren.` })

/** LStB Zeilen 22–27, 24c und 5 (ADR-0093): one field per printed line, the app adds them. */
export class LstbLinesDto {
  @ApiPropertyOptional({ ...moneyUnit('minor'), type: WageColumnsDto, nullable: true })
  @IsOptional()
  @IsObject()
  @Type(() => WageColumnsDto)
  @ValidateNested()
  wageColumns?: WageColumnsDto | null

  @ApiPropertyOptional(line(6150, 'Zeile 23 a/b: Arbeitnehmeranteil zur Rentenversicherung.'))
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  rvArbeitnehmer?: number | null

  @ApiPropertyOptional(line(6150, 'Zeile 22 a/b: Arbeitgeberanteil zur Rentenversicherung.'))
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  rvArbeitgeber?: number | null

  @ApiPropertyOptional(line(3100, 'Zeile 25: Arbeitnehmerbeitrag zur gesetzlichen Krankenversicherung.'))
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  kvArbeitnehmer?: number | null

  @ApiPropertyOptional(line(640, 'Zeile 26: Arbeitnehmerbeitrag zur sozialen Pflegeversicherung.'))
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  pvArbeitnehmer?: number | null

  @ApiPropertyOptional(line(520, 'Zeile 27: Arbeitnehmerbeitrag zur Arbeitslosenversicherung.'))
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  avArbeitnehmer?: number | null

  @ApiPropertyOptional(line(300, 'Zeile 24c: Pflegeversicherungs-Teil des steuerfreien Arbeitgeberzuschusses.'))
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  zuschussPv?: number | null

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, nullable: true, example: 92.31, description: 'Zeile 5: einbehaltener Solidaritätszuschlag, Euro mit Cent; weggelassen = unverändert, null = leeren.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999)
  solidaritaetszuschlag?: number | null
}

/** The stored lines, the sum the app keeps, and whether Zeile 24 still has to be answered. */
export class LstbLinesResponseDto {
  @ApiPropertyOptional({ ...moneyUnit('minor'), type: WageColumnsDto, nullable: true })
  wageColumns?: WageColumnsDto | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) rvArbeitnehmer!: number | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) rvArbeitgeber!: number | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) kvArbeitnehmer!: number | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) pvArbeitnehmer!: number | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) avArbeitnehmer!: number | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) zuschussPv!: number | null
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true }) solidaritaetszuschlag!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, description: 'Zeile 24 a–c zusammen, as stored through `lstb-zuschuesse`.' })
  zuschuesseKvPv!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, description: 'Zeile 24a or 24b, the health part: Zeile 24 less 24c; null while Zeile 24 is not answered.' })
  zuschussKv!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, description: 'Sum of Zeilen 23, 25, 26 and 27 once all four are recorded; the app stores it as `sozialversicherung`.' })
  sozialversicherung!: number | null

  @ApiProperty({ type: Boolean, description: 'Zeile 25 or 26 is filled and Zeile 24 not answered yet: the social security counts as incomplete.' })
  subsidyOpen!: boolean
}
