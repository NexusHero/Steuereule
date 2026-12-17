import type { Cents } from '@steuereule/core'
import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { TAX_OFFICE_REPORT_KINDS, type TaxOfficeReportKind } from '@steuereule/core'
import { IsString, Matches, MaxLength } from 'class-validator'

export class PrefillStateDto {
  @ApiProperty({ type: Boolean, description: 'False: the retrieval is not set up on this server; the app shows nothing of it (ADR-0121 rule 16).' })
  verfuegbar!: boolean

  @ApiProperty({ enum: ['keiner', 'beantragt', 'aktiv'], description: 'keiner: nothing requested; beantragt: the letter with the code is on its way; aktiv: the code was accepted.' })
  status!: 'keiner' | 'beantragt' | 'aktiv'

  @ApiProperty({ type: String, nullable: true, example: '2026-12-03', description: 'ISO date of the request.' })
  beantragtAm!: string | null

  @ApiProperty({ type: String, nullable: true, example: '2026-12-17', description: 'The day the letter should have arrived; only while beantragt.' })
  briefErwartetAm!: string | null

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  letzterAbrufAm!: string | null
}

export class EnterPrefillCodeDto {
  @ApiProperty({ type: String, example: 'AB12C-3DE45', description: 'The retrieval code from the letter, or one from Mein ELSTER or other software.' })
  @IsString()
  @MaxLength(32)
  @Matches(/^[A-Za-z0-9-\s]+$/)
  code!: string
}

export class RetrievalSummaryDto {
  @ApiProperty({ type: Number, description: 'Reports new or corrected since the last retrieval.' })
  geaenderteMeldungen!: number

  @ApiProperty({ type: Number, description: 'Empty fields filled, unconfirmed, with the origin finanzamt.' })
  gefuellt!: number

  @ApiProperty({ type: Number, description: 'Fields that kept their value and got the report as a proposal beside it.' })
  vorgeschlagen!: number
}

export class EnterPrefillCodeResponseDto {
  @ApiProperty({ type: PrefillStateDto })
  zustand!: PrefillStateDto

  @ApiProperty({ type: RetrievalSummaryDto })
  abruf!: RetrievalSummaryDto
}

export class EndPrefillResponseDto {
  @ApiProperty({ enum: ['widerrufen', 'nicht-unterstuetzt'], nullable: true, description: 'Whether the authorisation was withdrawn at the tax office; nicht-unterstuetzt: withdraw it in Mein ELSTER. null: there was none.' })
  widerruf!: 'widerrufen' | 'nicht-unterstuetzt' | null
}

export class PrefillReportFieldDto {
  @ApiProperty({ type: String, example: 'lstb.bruttoarbeitslohn' })
  key!: string

  @ApiProperty({ ...moneyUnit('byKey'), type: Object, oneOf: [{ type: 'string' }, { type: 'integer' }], example: '48000' })
  wert!: Cents | string
}

export class PrefillReportDto {
  @ApiProperty({ type: String })
  id!: string

  @ApiProperty({ enum: TAX_OFFICE_REPORT_KINDS })
  art!: TaxOfficeReportKind

  @ApiProperty({ type: String, example: 'Muster GmbH' })
  absender!: string

  @ApiProperty({ type: String, example: '2026-02-20' })
  gemeldetAm!: string

  @ApiProperty({ type: Number })
  version!: number

  @ApiProperty({ type: [PrefillReportFieldDto], description: 'The fields this report fills; empty when it is not taken over.' })
  felder!: PrefillReportFieldDto[]

  @ApiPropertyOptional({ enum: ['mehrere-meldungen', 'kein-zielfeld'], description: 'Why the report is shown and not taken over.' })
  nichtUebernommen?: 'mehrere-meldungen' | 'kein-zielfeld'
}

export class PrefillDeviationDto {
  @ApiProperty({ type: String, example: 'lstb.bruttoarbeitslohn' })
  key!: string

  @ApiProperty({ ...moneyUnit('byKey'), type: Object, oneOf: [{ type: 'string' }, { type: 'integer' }], description: 'What the tax office was told.' })
  gemeldet!: Cents | string

  @ApiProperty({ ...moneyUnit('byKey'), type: Object, oneOf: [{ type: 'string' }, { type: 'integer' }], description: 'What the user confirmed.' })
  eingetragen!: Cents | string

  @ApiProperty({ type: String })
  meldungId!: string
}

export class PrefillYearResponseDto {
  @ApiProperty({ type: [PrefillReportDto] })
  meldungen!: PrefillReportDto[]

  @ApiProperty({ type: [PrefillDeviationDto], description: 'Confirmed values that differ from a report: a notice, never a block (ADR-0121 rule 14).' })
  abweichungen!: PrefillDeviationDto[]
}
