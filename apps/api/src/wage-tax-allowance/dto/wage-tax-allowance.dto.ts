import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { RangeDto } from '../../tax-estimate/dto/tax-estimate.dto.js'

export type WageTaxAllowanceState = 'vorschlag' | 'unter-grenze' | 'keine-grundlage' | 'frist-noch-nicht' | 'jahr-ohne-parameter'
export type WageTaxAllowanceFilingDto = 'ja' | 'nein' | 'unklar'

/** The amounts by number of § 39a Abs. 1 Satz 1 EStG. */
export class WageTaxAllowancePartsDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'Nr. 1: Werbungskosten above the Arbeitnehmer-Pauschbetrag.' }) workExpensesEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'Nr. 2: Sonderausgaben above the Sonderausgaben-Pauschbetrag.' }) specialExpensesEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'Nr. 3: außergewöhnliche Belastungen above the zumutbare Belastung.' }) extraordinaryBurdensEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'Nr. 4: Pauschbeträge for Menschen mit Behinderungen and Hinterbliebene.' }) disabilityEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'Nr. 5: rental losses and four times the § 35a reduction.' }) negativeIncomeEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'Nr. 6: Freibeträge for children without Kindergeld.' }) childrenEur!: number
}

export class WageTaxAllowancePersonDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number }) annualEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number }) monthlyEur!: number
}

export class WageTaxAllowanceWindowDto {
  @ApiProperty({ type: String, example: '2025-11-01' }) from!: string
  @ApiProperty({ type: String, example: '2026-11-30' }) to!: string
}

/** The application the user recorded (§ 39a EStG): what the app remembers of it, without an amount. */
export class RecordedWageTaxAllowanceDto {
  @ApiProperty({ type: Number, description: 'The first year it applies to.' }) taxYear!: number
  @ApiProperty({ type: Number, description: 'The last year it holds (two calendar years, § 39a Abs. 1 Satz 3 EStG).' }) validThroughYear!: number
  @ApiProperty({ type: String, enum: ['ja', 'nein', 'unklar'], description: '§ 46 Abs. 2 Nr. 4 EStG: whether it makes the return mandatory.' })
  mandatoryFiling!: WageTaxAllowanceFilingDto
  @ApiProperty({ type: String, example: '2026-03-10' }) appliedOn!: string
  @ApiProperty({ type: Boolean, description: 'The year asked about is its last one: time to apply again for the next.' }) expiresAfterThisYear!: boolean
}

/** One shape for every state; the figures are set only for `vorschlag` (and the limit for `unter-grenze`). */
export class WageTaxAllowanceDto {
  @ApiProperty({ type: String, enum: ['vorschlag', 'unter-grenze', 'keine-grundlage', 'frist-noch-nicht', 'jahr-ohne-parameter'] })
  state!: WageTaxAllowanceState

  @ApiProperty({ type: Number, description: 'The year the Freibetrag is for: the year asked about until 30 November, then the next.' })
  taxYear!: number

  @ApiProperty({ type: Number, description: 'The year whose figures it is computed from (ADR-0032 Herkunft).' })
  basisYear!: number

  @ApiProperty({ type: String, enum: ['vorjahr'] })
  basis!: 'vorjahr'

  @ApiProperty({ type: () => WageTaxAllowanceWindowDto, description: '§ 39a Abs. 2 Satz 2, 3 EStG: 1 November of the year before to 30 November.' })
  window!: WageTaxAllowanceWindowDto

  @ApiProperty({ type: () => RecordedWageTaxAllowanceDto, nullable: true })
  recorded!: RecordedWageTaxAllowanceDto | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, required: false, description: 'The amount tested against the Antragsgrenze (§ 39a Abs. 2 Satz 4 EStG).' })
  testedEur?: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, required: false, description: 'The Antragsgrenze: 600 €.' })
  limitEur?: number

  @ApiProperty({ ...moneyUnit('cent'), type: Number, required: false }) annualEur?: number
  @ApiProperty({ type: () => WageTaxAllowancePartsDto, required: false }) parts?: WageTaxAllowancePartsDto
  @ApiProperty({ type: () => WageTaxAllowancePersonDto, isArray: true, required: false }) perPerson?: WageTaxAllowancePersonDto[]
  @ApiProperty({ type: Number, required: false, description: 'The first month the employer applies it (1–12).' }) firstMonth?: number
  @ApiProperty({ type: Number, required: false }) months?: number
  @ApiProperty({ type: Number, required: false }) validThroughYear?: number
  @ApiProperty({ type: String, enum: ['ja', 'nein', 'unklar'], required: false }) mandatoryFiling?: WageTaxAllowanceFilingDto

  @ApiProperty({ type: () => RangeDto, required: false, description: 'Less wage tax per month, a range from the annual tariff (no midpoint).' })
  monthly?: RangeDto

  @ApiProperty({ type: () => RangeDto, required: false, description: 'The same for the year: what otherwise comes back with the refund of the next year.' })
  annual?: RangeDto
}
