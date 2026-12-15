import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'
import { DAILY_BENEFIT_SOURCES, type DailyBenefitSource, type Cents, type Rappen } from '@steuereule/core'
import { ExchangeRateDto } from './exchange-rate.dto.js'

/** One CH line item with full provenance. */
export class ChItemDto {
  @ApiProperty({ type: String, description: 'Stable line-item id.' })
  id!: string

  @ApiProperty({ enum: ['Bruttolohn', 'Quellensteuer', 'Pensionskasse', 'Saeule3a', 'Krankenkasse'], description: 'The CH line-item kind.' })
  kind!: string

  @ApiPropertyOptional({ type: String, description: 'The Lohnausweis Ziffer (when from the Lohnausweis).' })
  digit?: string

  @ApiProperty({ ...moneyCount('rappen'), description: 'CHF amount as entered (ADR-036: CHF führt).' })
  amountChf!: Rappen

  @ApiProperty({ ...moneyCount('cent'), description: 'EUR amount = chfNachEur(betragChf, kurs), rounded to cents.' })
  amountEur!: Cents

  @ApiProperty({ enum: ['einnahme', 'vorsorgeaufwand', 'anrechnung'], description: 'The fold bucket (Rolle).' })
  role!: string

  @ApiProperty({ type: ExchangeRateDto, description: 'The Kurs the conversion was made with.' })
  exchangeRate!: ExchangeRateDto
}

/** The PUT body for the optional Säule 3a / Krankenkasse amounts. */
export class PutProvisionDto {
  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Säule 3a whole-CHF amount, or null to clear.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  saeule3aChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Krankenkasse in CHF including rappen, or null to clear.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  krankenkasseChf?: Rappen | null
}

/** The PUT body for Ziffer 15 Bemerkungen. */
export class PutRemarksDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'The free-text remark, or null to clear.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  text?: string | null
}

/** The PUT body for the Anlage-N-Gre facts beyond the Lohnausweis. */
export class PutNGreDto {
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(366)
  agreedDays?: number | null

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(366)
  roundTrips?: number | null

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  nonReturnLimit?: number | null


  @ApiPropertyOptional({ type: String, nullable: true, description: 'Arbeitgeber, Zeile 89.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  arbeitgeberName?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Arbeitgeber, Zeile 90.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  arbeitgeberStrasse?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Arbeitgeber, Zeile 91.' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  arbeitgeberPlzOrt?: string | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — Kinder-/Ausbildungszulagen in Ziffer 8 (Zeilen 8/76).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  familienzulagenChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — employee Krankentaggeld premium (Zeile 80), not the Taggeld paid out.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  krankentaggeldChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — Säule 2a Obligatorium, employee (Zeile 84).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  pkArbeitnehmerChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — Säule 2a Obligatorium, employer (Zeile 87).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  pkArbeitgeberChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — all employer pension contributions; the part above the Obligatorium is taxable wage (Zeile 20).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  pkArbeitgeberGesamtChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — tax-free Krankentaggeld paid out and contained in Ziffer 8 (Zeilen 9/76).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  steuerfreiesKrankentaggeldChf?: Rappen | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — daily benefit of the Swiss accident insurance (UVG/SUVA) paid out and contained in Ziffer 8 (line „SUVA – Geld“). Tax-free, but it raises the tax rate (§ 32b EStG).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  steuerfreiesUnfalltaggeldChf?: Rappen | null

  @ApiPropertyOptional({
    type: String,
    enum: DAILY_BENEFIT_SOURCES,
    nullable: true,
    description:
      'Source and contractual entitlement to a payment included in gross wages. A remark alone cannot confirm entitlement.',
  })
  @IsOptional()
  @IsIn(DAILY_BENEFIT_SOURCES)
  taggeldQuelle?: DailyBenefitSource | null

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Employer share of the Krankentaggeld premium in percent, 0–100 (Zeilen 18, 95, 96).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  krankentaggeldArbeitgeberProzent?: number | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — employer Krankentaggeld contribution; only needed when the employer pays 100 %.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  krankentaggeldArbeitgeberChf?: Rappen | null

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Employer share of the NBUV premium in percent, 0–100 (Zeilen 19, 97, 98).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  nbuvArbeitgeberProzent?: number | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — employer NBUV contribution; only needed when the employer pays 100 %.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  nbuvArbeitgeberChf?: Rappen | null

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'Any of N-Gre Zeilen 7, 10–14, 16, 17, 21 or 22 applies.' })
  @IsOptional()
  @IsBoolean()
  specialCases?: boolean | null

  @ApiPropertyOptional({ ...moneyCount('rappen'), nullable: true, description: 'Whole CHF — supplementary health insurance (VVG): other provision, not basic cover (ADR-0093).' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(99_999_999_900)
  krankenkasseZusatzChf?: Rappen | null

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'Anlage Vorsorgeaufwand Zeile 49: entitled to tax-free subsidies or employer contributions to health insurance.' })
  @IsOptional()
  @IsBoolean()
  kvZuschussAnspruch?: boolean | null

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'The family allowance is contained in the gross wage of Ziffer 8; only then Zeile 8 deducts it (ADR-0093).' })
  @IsOptional()
  @IsBoolean()
  familienzulagenImBruttolohn?: boolean | null
}

/** The stored Anlage-N-Gre facts. */
export class NGreDetailsDto {
  @ApiPropertyOptional({ type: Number, nullable: true })
  agreedDays?: number | null

  @ApiPropertyOptional({ type: Number, nullable: true })
  roundTrips?: number | null

  @ApiPropertyOptional({ type: Number, nullable: true })
  nonReturnLimit?: number | null


  @ApiProperty({ type: String, nullable: true })
  arbeitgeberName!: string | null

  @ApiProperty({ type: String, nullable: true })
  arbeitgeberStrasse!: string | null

  @ApiProperty({ type: String, nullable: true })
  arbeitgeberPlzOrt!: string | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  familienzulagenChf!: Rappen | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  krankentaggeldChf!: Rappen | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  pkArbeitnehmerChf!: Rappen | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  pkArbeitgeberChf!: Rappen | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  pkArbeitgeberGesamtChf!: Rappen | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  steuerfreiesKrankentaggeldChf!: Rappen | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  steuerfreiesUnfalltaggeldChf!: Rappen | null

  @ApiProperty({ type: String, enum: DAILY_BENEFIT_SOURCES, nullable: true, description: 'Where a daily benefit in Ziffer 8 came from; null = not answered.' })
  taggeldQuelle!: DailyBenefitSource | null

  @ApiProperty({ type: Number, nullable: true })
  krankentaggeldArbeitgeberProzent!: number | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  krankentaggeldArbeitgeberChf!: Rappen | null

  @ApiProperty({ type: Number, nullable: true })
  nbuvArbeitgeberProzent!: number | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  nbuvArbeitgeberChf!: Rappen | null

  @ApiProperty({ type: Boolean, nullable: true })
  specialCases!: boolean | null

  @ApiProperty({ ...moneyCount('rappen'), nullable: true })
  krankenkasseZusatzChf!: Rappen | null

  @ApiProperty({ type: Boolean, nullable: true })
  kvZuschussAnspruch!: boolean | null

  @ApiProperty({ type: Boolean, nullable: true })
  familienzulagenImBruttolohn!: boolean | null
}
