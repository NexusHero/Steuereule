import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { RangeDto } from '../../tax-estimate/dto/tax-estimate.dto.js'
import { STAND_IN_PARTS, type StandInPart } from '../stand-in-tax-case.reader.js'

export class PreviewEstimateDto {
  @ApiProperty({ enum: ['spanne', 'offen', 'nicht-moeglich'], description: '`offen`: something is missing, named in `missing`; `nicht-moeglich`: the app has no estimate for this case, see `reason`.' })
  kind!: 'spanne' | 'offen' | 'nicht-moeglich'

  @ApiPropertyOptional({ type: () => RangeDto, description: 'Positive = Erstattung, negative = Nachzahlung.' })
  result?: RangeDto

  @ApiPropertyOptional({ type: () => RangeDto })
  incomeTax?: RangeDto

  @ApiPropertyOptional({ type: () => RangeDto })
  taxableIncome?: RangeDto

  @ApiPropertyOptional({ type: Boolean, description: 'The preview is of a joint return.' })
  jointAssessment?: boolean

  @ApiPropertyOptional({ type: [String] })
  missing?: readonly string[]

  @ApiPropertyOptional({ type: String })
  reason?: string
}

export class HouseholdRoomDto {
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'The reduction of the tax the entered amounts already give.' }) reductionEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'The reduction still free under the cap.' }) roomEur!: number
  @ApiProperty({ ...moneyUnit('cent'), type: Number, description: 'What has to be spent on labour to use the room in full.' }) spendForRoomEur!: number
}

/** One shape for the four levers; only the fields of the given `id` are set. */
export class YearEndLeverDto {
  @ApiProperty({ enum: ['altersvorsorge', 'haushalt', 'pauschale', 'spende'] })
  id!: 'altersvorsorge' | 'haushalt' | 'pauschale' | 'spende'

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`altersvorsorge`: the cap of § 10 Abs. 3 EStG.' }) capEur?: number
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`altersvorsorge`: the basic provisions entered.' }) enteredEur?: number
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`altersvorsorge`: what is left under the cap.' }) roomEur?: number
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`altersvorsorge`: the further payment the saving is priced for.' }) extraEur?: number
  @ApiPropertyOptional({ type: () => RangeDto, description: '`altersvorsorge`, `spende`: the income tax the example saves, without Soli and church tax.' }) saving?: RangeDto
  @ApiPropertyOptional({ type: () => HouseholdRoomDto, description: '`haushalt`: § 35a Abs. 2 EStG.' }) services?: HouseholdRoomDto
  @ApiPropertyOptional({ type: () => HouseholdRoomDto, description: '`haushalt`: § 35a Abs. 3 EStG.' }) craftsmen?: HouseholdRoomDto
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`pauschale`: the Arbeitnehmer-Pauschbetrag of the year.' }) lumpSumEur?: number
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`pauschale`: the work expenses entered.' }) expensesEur?: number
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`pauschale`: what is missing to the lump sum.' }) gapEur?: number
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, description: '`spende`: the donation the saving is priced for.' }) exampleEur?: number
}

export class YearPreviewDto {
  @ApiProperty({ type: Number, example: 2026 }) taxYear!: number
  @ApiProperty({ type: String, format: 'date', example: '2026-12-09', description: 'The day the preview is of.' }) asOf!: string
  @ApiProperty({ type: String, format: 'date', example: '2026-12-31', description: 'The last day on which something still counts for the year.' }) deadline!: string
  @ApiProperty({ type: Number, example: 2025, description: 'The year that stands in where the running year is empty.' }) basedOnYear!: number

  @ApiProperty({ enum: STAND_IN_PARTS, isArray: true, description: 'The parts of the case that took a value from `basedOnYear`. Nothing of them is written into the running year.' })
  standIns!: readonly StandInPart[]

  @ApiProperty({ type: () => PreviewEstimateDto }) estimate!: PreviewEstimateDto
  @ApiProperty({ type: () => [YearEndLeverDto], description: 'What still lowers the tax until the deadline; empty without an estimate.' }) levers!: readonly YearEndLeverDto[]
}
