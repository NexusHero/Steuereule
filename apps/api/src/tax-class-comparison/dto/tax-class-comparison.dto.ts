import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'

const COMBINATIONS = ['III/V', 'V/III', 'IV/IV', 'IV/IV-Faktor'] as const

/** One partner's month in one tax class combination. */
export class PartnerMonthDto {
  @ApiProperty({ type: Number, enum: [3, 4, 5], example: 3 })
  taxClass!: number

  @ApiProperty({ type: Number, nullable: true, example: null, description: 'The § 39f EStG factor in IV/IV with factor, else null.' })
  factor!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 5000, description: 'Monthly gross wage: the annual gross over twelve, cents dropped.' })
  gross!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 527.25 })
  wageTax!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 0 })
  solidaritySurcharge!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 0 })
  churchTax!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, example: 1057.5, description: 'Employee social contributions; null in the Übergangsbereich (≤ 2.000 € a month), where they are not modelled.' })
  socialContributions!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, example: 3415.25, description: 'Gross minus taxes minus contributions; null where the contributions are.' })
  net!: number | null
}

export class TaxClassVariantDto {
  @ApiProperty({ type: String, enum: COMBINATIONS, example: 'III/V', description: 'Partner A first: III/V means A in III, B in V.' })
  combination!: (typeof COMBINATIONS)[number]

  @ApiProperty({ type: Boolean, description: 'False only for the factor variant when the factor would not be below 1 (§ 39f Abs. 1 EStG).' })
  available!: boolean

  @ApiProperty({ type: PartnerMonthDto })
  partnerA!: PartnerMonthDto

  @ApiProperty({ type: PartnerMonthDto })
  partnerB!: PartnerMonthDto

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 9800, description: 'Wage tax, Soli and church tax of both over twelve months.' })
  withheldPerYear!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 674, description: 'Annual tax minus withheld: above 0 a back payment, below 0 a refund.' })
  settlement!: number

  @ApiProperty({ type: Boolean, description: '§ 46 Abs. 2 Nr. 3a EStG: both earn wages and one is in class V, or the factor is entered.' })
  filingMandatory!: boolean
}

export class AnnualTaxDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 10474, description: 'Y of § 39f Abs. 1 Satz 3 EStG: the income tax of the joint assessment, whole euros.' })
  incomeTax!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 0 })
  solidaritySurcharge!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 0 })
  churchTax!: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, example: 10474 })
  total!: number
}

export class GrossPrefillDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, example: 60000, description: 'The caller’s annual gross wage from the own Lohnsteuerbescheinigung (Zeile 3), when recorded.' })
  grossA!: number | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, example: 25000, description: 'The spouse’s annual gross wage through the coupling, only with the spouse’s consent for the year.' })
  grossB!: number | null
}

export class GrossSourceDto {
  @ApiProperty({ type: String, enum: ['lstb', 'eingabe'] })
  grossA!: 'lstb' | 'eingabe'

  @ApiProperty({ type: String, enum: ['kopplung', 'eingabe'] })
  grossB!: 'kopplung' | 'eingabe'
}

/** The one response shape of `GET /v1/steuerjahre/{jahr}/steuerklassenvergleich`. */
export class TaxClassComparisonDto {
  @ApiProperty({ type: String, enum: ['vergleich', 'offen', 'nicht-moeglich'], example: 'vergleich' })
  kind!: 'vergleich' | 'offen' | 'nicht-moeglich'

  @ApiPropertyOptional({ type: String, enum: ['jahr-ohne-pap', 'nicht-verheiratet'], description: 'Why there is no comparison (kind "nicht-moeglich").' })
  reason?: 'jahr-ohne-pap' | 'nicht-verheiratet'

  @ApiPropertyOptional({ type: [Number], example: [2025, 2026], description: 'The years with an official BMF wage tax pseudocode (kind "nicht-moeglich").' })
  supportedYears?: number[]

  @ApiPropertyOptional({ type: [String], enum: ['bruttoA', 'bruttoB'], description: 'The wages still to type in (kind "offen").' })
  missing?: ('bruttoA' | 'bruttoB')[]

  @ApiPropertyOptional({ type: Boolean, description: 'The spouse has not agreed to the year, so the spouse’s wage was not read (API-3).' })
  consentMissing?: boolean

  @ApiPropertyOptional({ type: GrossPrefillDto })
  prefill?: GrossPrefillDto

  @ApiPropertyOptional({ type: GrossSourceDto, description: 'Where each wage of the comparison comes from (kind "vergleich").' })
  source?: GrossSourceDto

  @ApiPropertyOptional({ type: AnnualTaxDto, description: 'The tax of the year: the same in every variant (kind "vergleich").' })
  annualTax?: AnnualTaxDto

  @ApiPropertyOptional({ type: Number, nullable: true, example: 0.936, description: 'The factor of § 39f EStG, three decimals truncated; null when it would not be below 1.' })
  factor?: number | null

  @ApiPropertyOptional({ type: [TaxClassVariantDto] })
  variants?: TaxClassVariantDto[]

  @ApiPropertyOptional({ type: String, enum: COMBINATIONS, nullable: true, description: 'The combination of the interview answer „steuerklassen“, null when unanswered.' })
  current?: (typeof COMBINATIONS)[number] | null
}
