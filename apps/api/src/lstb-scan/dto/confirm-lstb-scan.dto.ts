import type { Cents } from '@steuereule/core'
import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator'

const line = (example: number, description: string) => ({ ...moneyUnit('cent'), type: Number, example, description: `${description} Euro mit Cent; weggelassen = nicht gelesen, bleibt wie es ist.` })

/** The further lines of a scanned LStB the user confirmed (ADR-0093): one per field of the mask. */
export class ConfirmLstbScanLinesDto {
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, example: 12.34, description: 'Zeile 5: Solidaritätszuschlag, Euro mit Cent.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  solidaritaetszuschlag?: Cents

  @ApiPropertyOptional(line(576, 'Zeile 6: Kirchensteuer.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  kirchensteuer?: Cents

  @ApiPropertyOptional(line(121, 'Zeile 7: Kirchensteuer des Ehegatten/Lebenspartners.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  kirchensteuerEhegatte?: Cents

  @ApiPropertyOptional(line(4474, 'Zeile 22 a/b: Arbeitgeberanteil zur Rentenversicherung.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  rvArbeitgeber?: Cents

  @ApiPropertyOptional(line(4464, 'Zeile 23 a/b: Arbeitnehmeranteil zur Rentenversicherung.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  rvArbeitnehmer?: Cents

  @ApiPropertyOptional(line(2251, 'Zeile 24 a–c: steuerfreie Arbeitgeberzuschüsse zur Kranken- und Pflegeversicherung.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschuesseKvPv?: Cents

  @ApiPropertyOptional(line(451, 'Zeile 24c: Pflegeversicherungs-Teil des Zuschusses.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  zuschussPv?: Cents

  @ApiPropertyOptional(line(3651, 'Zeile 25: Krankenversicherung.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  kvArbeitnehmer?: Cents

  @ApiPropertyOptional(line(816, 'Zeile 26: Pflegeversicherung.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  pvArbeitnehmer?: Cents

  @ApiPropertyOptional(line(624, 'Zeile 27: Arbeitslosenversicherung.'))
  @IsOptional()
  @IsInt()
  @Min(0)
  avArbeitnehmer?: Cents
}

/** Atomic batch confirmation DTO for pre-filled LStB scan values with explicit receipt provenance (#444). */
export class ConfirmLstbScanDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 54320, description: 'Bruttoarbeitslohn (Zeile 3) in EUR with cents.' })
  @IsInt()
  @Min(0)
  bruttoarbeitslohn!: Cents

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 9840, description: 'Einbehaltene Lohnsteuer (Zeile 4) in EUR including cents.' })
  @IsInt()
  @Min(0)
  lohnsteuer!: Cents

  @ApiPropertyOptional({ ...moneyUnit('cent'),
    type: Number,
    nullable: true,
    example: 10912,
    description:
      'SV-Arbeitnehmeranteil (Summe Zeilen 23/23a/23b, 25, 26 und 27) in EUR including cents. Absent or null when unreadable: the field stays open, or on a further certificate the recorded sum stands (ADR-0083).',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  sozialversicherung?: Cents | null

  @ApiPropertyOptional({ type: String, example: 'beleg-123', description: 'Optional receipt id for { kind: "beleg", receiptId } provenance.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  receiptId?: string

  @ApiPropertyOptional({ type: Boolean, example: false, description: 'Must be true to overwrite already captured LStB fields (ADR-0008).' })
  @IsOptional()
  @IsBoolean()
  overwriteExisting?: boolean

  @ApiPropertyOptional({ type: Boolean, example: false, description: 'Adds the values to a certificate already captured for the year (second employer, later payment) instead of replacing it. The same certificate twice is refused (409 LSTB_SAME_CERTIFICATE).' })
  @IsOptional()
  @IsBoolean()
  addToExisting?: boolean

  @ApiPropertyOptional({ type: ConfirmLstbScanLinesDto, description: 'The further lines read and confirmed with the three values; each is written to its field of the mask.' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ConfirmLstbScanLinesDto)
  lines?: ConfirmLstbScanLinesDto

  @ApiPropertyOptional({ type: String, example: 'Beispielwerke GmbH', description: 'The employer as the certificate names it (ADR-0099 §8); on a further certificate one already recorded stays.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  arbeitgeber?: string

  @ApiPropertyOptional({ type: [String], example: ['act-1', 'act-2', 'act-3'], description: 'Staged advisor actionIds fulfilled by this confirmation.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  actionIds?: string[]
}
