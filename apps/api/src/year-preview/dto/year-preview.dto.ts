import type { Cents } from '@steuereule/core'
import { moneyCount } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { EstimateMoneyRangeDto } from '../../tax-estimate/dto/tax-estimate.dto.js'
import { STAND_IN_PARTS, type StandInPart } from '../stand-in-tax-case.reader.js'

export class PreviewEstimateDto {
  @ApiProperty({ enum: ['spanne', 'offen', 'nicht-moeglich'], description: '`offen`: something is missing, named in `missing`; `nicht-moeglich`: the app has no estimate for this case, see `reason`.' })
  kind!: 'spanne' | 'offen' | 'nicht-moeglich'

  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto, description: 'Positive = Erstattung, negative = Nachzahlung.' })
  result?: EstimateMoneyRangeDto

  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto })
  incomeTax?: EstimateMoneyRangeDto

  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto })
  taxableIncome?: EstimateMoneyRangeDto

  @ApiPropertyOptional({ type: Boolean, description: 'The preview is of a joint return.' })
  jointAssessment?: boolean

  @ApiPropertyOptional({ type: [String] })
  missing?: readonly string[]

  @ApiPropertyOptional({ type: String })
  reason?: string
}

export class HouseholdRoomDto {
  @ApiProperty({ ...moneyCount('cent'), description: 'The reduction of the tax the entered amounts already give.' }) reductionEur!: Cents
  @ApiProperty({ ...moneyCount('cent'), description: 'The reduction still free under the cap.' }) roomEur!: Cents
  @ApiProperty({ ...moneyCount('cent'), description: 'What has to be spent on labour to use the room in full.' }) spendForRoomEur!: Cents
}

/** One shape for the four levers; only the fields of the given `id` are set. */
export class YearEndLeverDto {
  @ApiProperty({ enum: ['altersvorsorge', 'haushalt', 'pauschale', 'spende'] })
  id!: 'altersvorsorge' | 'haushalt' | 'pauschale' | 'spende'

  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`altersvorsorge`: the cap of § 10 Abs. 3 EStG.' }) capEur?: Cents
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`altersvorsorge`: the basic provisions entered.' }) enteredEur?: Cents
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`altersvorsorge`: what is left under the cap.' }) roomEur?: Cents
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`altersvorsorge`: the further payment the saving is priced for.' }) extraEur?: Cents
  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto, description: '`altersvorsorge`, `spende`: the income tax the example saves, without Soli and church tax.' }) saving?: EstimateMoneyRangeDto
  @ApiPropertyOptional({ type: () => HouseholdRoomDto, description: '`haushalt`: § 35a Abs. 2 EStG.' }) services?: HouseholdRoomDto
  @ApiPropertyOptional({ type: () => HouseholdRoomDto, description: '`haushalt`: § 35a Abs. 3 EStG.' }) craftsmen?: HouseholdRoomDto
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`pauschale`: the Arbeitnehmer-Pauschbetrag of the year.' }) lumpSumEur?: Cents
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`pauschale`: the work expenses entered.' }) expensesEur?: Cents
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`pauschale`: what is missing to the lump sum.' }) gapEur?: Cents
  @ApiPropertyOptional({ ...moneyCount('cent'), description: '`spende`: the donation the saving is priced for.' }) exampleEur?: Cents
}

export class AnnualFigureDto {
  @ApiProperty({ enum: ['wage','rent','pension','business'] }) kind!: 'wage' | 'rent' | 'pension' | 'business'
  @ApiProperty(moneyCount('cent')) amountEur!: Cents
  @ApiProperty({ type: Boolean }) prior!: boolean
  @ApiPropertyOptional({ enum:['EUR','CHF','both'] }) currency?: 'EUR'|'CHF'|'both'
  @ApiPropertyOptional({ type: Number }) rate?: number
  @ApiPropertyOptional({ type: String }) rateMonth?: string
  @ApiPropertyOptional({ type: String }) rateSource?: string
}

export class PersonalForecastDto {
  @ApiProperty({ enum: ['A','B'] }) person!: 'A' | 'B'
  @ApiProperty({ type: Number }) revision!: number
  @ApiProperty({ type: () => [AnnualFigureDto] }) evidence!: AnnualFigureDto[]
  @ApiProperty({ type: [String] }) gaps!: string[]
  @ApiProperty({ type: [String] }) issues!: string[]
  @ApiPropertyOptional(moneyCount('cent')) totalEur?: Cents
}

export class MonthlyForecastDto {
  @ApiProperty({ type: () => [PersonalForecastDto] }) people!: PersonalForecastDto[]
  @ApiProperty(moneyCount('cent')) includedEur!: Cents
  @ApiProperty(moneyCount('cent')) savedEur!: Cents
  @ApiProperty({ type: Number }) remaining!: number
  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto }) balance?: EstimateMoneyRangeDto
  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto }) need?: EstimateMoneyRangeDto
  @ApiPropertyOptional(moneyCount('cent')) openEur?: Cents
  @ApiPropertyOptional(moneyCount('cent')) paidEur?: Cents
}

export class YearPreviewDto {
  @ApiPropertyOptional({ type: () => MonthlyForecastDto }) planning?: MonthlyForecastDto
  @ApiProperty({ type: Number, example: 2026 }) taxYear!: number
  @ApiProperty({ type: String, format: 'date', example: '2026-12-09', description: 'The day the preview is of.' }) asOf!: string
  @ApiProperty({ type: String, format: 'date', example: '2026-12-31', description: 'The last day on which something still counts for the year.' }) deadline!: string
  @ApiProperty({ type: Number, example: 2025, description: 'The year that stands in where the running year is empty.' }) basedOnYear!: number

  @ApiProperty({ enum: STAND_IN_PARTS, isArray: true, description: 'The parts of the case that took a value from `basedOnYear`. Nothing of them is written into the running year.' })
  standIns!: readonly StandInPart[]

  @ApiProperty({ type: () => PreviewEstimateDto }) estimate!: PreviewEstimateDto
  @ApiProperty({ type: () => [YearEndLeverDto], description: 'What still lowers the tax until the deadline; empty without an estimate.' }) levers!: readonly YearEndLeverDto[]
}

export class AssumptionStepDto {
  @ApiProperty({ enum: ['A','B'] }) person!: 'A'|'B'
  @ApiProperty({ enum: ['credit','allowance','payment'] }) rule!: 'credit'|'allowance'|'payment'
  @ApiPropertyOptional({ type: String }) missing?: string
  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto }) before?: EstimateMoneyRangeDto
  @ApiPropertyOptional({ type: () => EstimateMoneyRangeDto }) after?: EstimateMoneyRangeDto
  @ApiPropertyOptional(moneyCount('cent')) originalEur?: Cents
  @ApiPropertyOptional(moneyCount('cent')) alternativeEur?: Cents
  @ApiPropertyOptional({ type: Number }) rate?: number
  @ApiPropertyOptional({ type: String }) rateSource?: string
}

export class AssumptionsDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: () => [AssumptionStepDto] }) steps!: AssumptionStepDto[]
}
