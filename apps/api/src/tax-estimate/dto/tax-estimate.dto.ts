import type { Cents } from '@steuereule/core'
import { moneyCount, moneyUnit } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'

export class RangeDto {
  @ApiProperty({ ...moneyUnit('context'), type: Number }) from!: number
  @ApiProperty({ ...moneyUnit('context'), type: Number }) to!: number
}

export class EstimateMoneyRangeDto {
  @ApiProperty(moneyCount('cent')) from!: Cents
  @ApiProperty(moneyCount('cent')) to!: Cents
}

export class EstimateLossesDto {
  @ApiProperty(moneyCount('cent')) carryBackDeductedEur!: Cents
  @ApiProperty(moneyCount('cent')) carryForwardDeductedEur!: Cents
  @ApiProperty(moneyCount('cent')) gdeAfterLossesEur!: Cents
  @ApiProperty(moneyCount('cent')) newLossEur!: Cents
  @ApiProperty(moneyCount('cent')) remainingCarryForwardEur!: Cents
}

export class EstimateCreditBasisDto {
  @ApiProperty(moneyCount('cent')) volumeEur!: Cents
  @ApiProperty(moneyCount('cent')) tradeIncomeEur!: Cents
  @ApiProperty(moneyCount('cent')) totalIncomeEur!: Cents
}

export class BusinessEstimateDto {
  @ApiProperty(moneyCount('cent')) selfEmployedEur!: Cents
  @ApiProperty(moneyCount('cent')) tradeEur!: Cents
  @ApiProperty(moneyCount('cent')) gdeEur!: Cents

  @ApiProperty({ type: EstimateLossesDto }) losses!: EstimateLossesDto
  @ApiProperty({ type: EstimateMoneyRangeDto }) tradeTaxCredit!: EstimateMoneyRangeDto
  @ApiProperty({ type: EstimateCreditBasisDto, required: false }) tradeTaxCreditBasis?: EstimateCreditBasisDto
}

/** Kirchensteuer in the estimate (ADR-0063): none, honest "offen" with the reason, or a range. */
export class ChurchTaxEstimateDto {
  @ApiProperty({ enum: ['none', 'offen', 'spanne'] })
  kind!: 'none' | 'offen' | 'spanne'

  @ApiProperty({
    type: String,
    required: false,
    enum: ['konfession-fehlt', 'kappung-unbekannt', 'kirchgeld-unbekannt', 'einbehalt-fehlt'],
    description: 'Why the church tax is open (kind "offen").',
  })
  reason?: 'konfession-fehlt' | 'kappung-unbekannt' | 'kirchgeld-unbekannt' | 'einbehalt-fehlt'

  @ApiProperty({ type: () => EstimateMoneyRangeDto, required: false, description: 'Church tax due for the year (kind "spanne").' })
  due?: EstimateMoneyRangeDto

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'Church tax withheld per LStB (Zeilen 6 und 7).' })
  withheld?: Cents

  @ApiProperty({ type: Boolean, required: false, description: 'The church would cap the tax on application (Kappung auf Antrag).' })
  capOnApplication?: boolean
}

/** One shape for all three states; only the fields of the given `kind` are set. */
export class TaxEstimateDto {
  @ApiProperty({ enum: ['spanne', 'offen', 'nicht-moeglich'] })
  kind!: 'spanne' | 'offen' | 'nicht-moeglich'

  @ApiProperty({ type: () => EstimateMoneyRangeDto, required: false, description: 'Positive = Erstattung, negative = Nachzahlung.' })
  result?: EstimateMoneyRangeDto

  @ApiProperty({ type: () => EstimateMoneyRangeDto, required: false })
  incomeTax?: EstimateMoneyRangeDto

  @ApiProperty({ type: () => EstimateMoneyRangeDto, required: false })
  taxableIncome?: EstimateMoneyRangeDto

  @ApiProperty({ type: EstimateMoneyRangeDto, required: false })
  solidaritaetszuschlag?: EstimateMoneyRangeDto

  @ApiProperty({ type: BusinessEstimateDto, required: false })
  business?: BusinessEstimateDto

  @ApiProperty({ type: Boolean, required: false })
  jointAssessment?: boolean

  @ApiProperty({ type: () => EstimateMoneyRangeDto, required: false })
  provision?: EstimateMoneyRangeDto

  @ApiProperty({ ...moneyCount('cent'), required: false })
  werbungskosten?: Cents

  @ApiProperty({ ...moneyCount('cent'), required: false })
  specialExpenses?: Cents

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'Lohnsteuer or creditable Swiss Quellensteuer already paid.' })
  anrechnung?: Cents

  @ApiProperty({ type: Boolean, required: false, description: 'True when church tax applies but is not part of the estimate.' })
  churchTaxOpen?: boolean

  @ApiProperty({ type: () => ChurchTaxEstimateDto, required: false })
  churchTax?: ChurchTaxEstimateDto

  @ApiProperty({ type: [String], required: false })
  missing?: string[]

  @ApiProperty({ type: String, required: false, enum: ['nur-angestellte', 'verheiratet', 'besondere-lebenslage', 'jahr-ohne-tarif', 'kein-grenzgaenger'] })
  reason?: string

  @ApiProperty({ type: Number, required: false, description: 'Number of deferred catalog deduction amounts.' })
  laterAmounts?: number

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'Income tax prepayments of the year (§ 37 EStG), already included in the result (ADR-0081).' })
  prepayments?: Cents
}
