import { moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { GERMAN_DATE_PATTERN } from '@steuereule/core'
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'
import { MEANS_OF_TRANSPORT, type MeansOfTransport } from '../commute.repository.js'

export class CommuteInputsDto {
  @ApiProperty({ type: [Number], example: [1, 2, 3, 4, 5], description: 'ISO weekdays worked (1 = Monday … 7 = Sunday).' })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  workdays!: readonly (1 | 2 | 3 | 4 | 5 | 6 | 7)[]

  @ApiProperty({ type: Number, example: 30 })
  @IsInt()
  @Min(0)
  @Max(366)
  vacationDays!: number

  @ApiProperty({ type: Number, example: 5 })
  @IsInt()
  @Min(0)
  @Max(366)
  sickDays!: number

  @ApiProperty({ type: Number, example: 20 })
  @IsInt()
  @Min(0)
  @Max(366)
  homeOfficeDays!: number

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  claimHomeOffice?: boolean | null

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  otherWorkplaceAvailable?: boolean | null

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  vacationDaysKnown?: boolean | null

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  sickDaysKnown?: boolean | null

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  @IsOptional()
  @IsBoolean()
  homeOfficeDaysKnown?: boolean | null

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  secondPublicHolidayRegion?: string | null

  @ApiProperty({ type: Number, nullable: true, example: 23, description: 'One-way distance in full kilometres.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  oneWayKm!: number | null

  @ApiProperty({ type: String, enum: MEANS_OF_TRANSPORT, nullable: true, example: 'pkw' })
  @IsOptional()
  @IsIn(MEANS_OF_TRANSPORT)
  transport!: MeansOfTransport | null

  @ApiProperty({ type: String, nullable: true, example: '79539 Lörrach, Hauptstraße 1' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  workplace!: string | null

  @ApiPropertyOptional({ type: Number, nullable: true, example: 11, description: 'Confirmed public holidays on working days, subtracted from the commute days.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30)
  publicHolidays?: number | null

  @ApiPropertyOptional({ type: String, nullable: true, example: 'BW', description: 'German state or Swiss canton the holiday suggestion came from.' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  publicHolidayRegion?: string | null

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, nullable: true, example: 110, description: 'Werbungskosten Kz 310: professional bodies, e.g. a trade union. Exact to cents. Omitted keeps what is stored.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  professionalBodiesEur?: number | null

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Berufskleidung', description: 'Which bodies (Anlage N Zeile 53).' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  professionalBodiesNote?: string | null

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, nullable: true, example: 110, description: 'Werbungskosten Kz 320: work tools and typical work clothing. Exact to cents. Omitted keeps what is stored.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  workEquipmentEur?: number | null

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Berufskleidung', description: 'What the work tools were (Anlage N Zeile 54).' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  workEquipmentNote?: string | null

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, nullable: true, example: 110, description: 'Werbungskosten Kz 380: account fees (16 € a year are accepted without proof). Exact to cents. Omitted keeps what is stored.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  accountFeesEur?: number | null

  @ApiPropertyOptional({ ...moneyUnit('cent'), type: Number, nullable: true, example: 110, description: 'Werbungskosten Kz 380: other expenses, e.g. applications. Exact to cents. Omitted keeps what is stored.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  otherWorkExpensesEur?: number | null

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Berufskleidung', description: 'What the other expenses were (Anlage N Zeile 63).' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  otherWorkExpensesNote?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, example: '01.01.2024', description: 'This way to work from (DD.MM.YYYY), when not the whole year (ADR-0079).' })
  @IsOptional()
  @Matches(GERMAN_DATE_PATTERN)
  periodFrom?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, example: '31.10.2024', description: 'This way to work until (DD.MM.YYYY).' })
  @IsOptional()
  @Matches(GERMAN_DATE_PATTERN)
  periodTo?: string | null

  @ApiPropertyOptional({ type: Number, nullable: true, example: 87, description: 'A second way to work after a change of job: one-way km.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(999)
  secondOneWayKm?: number | null

  @ApiPropertyOptional({ type: String, enum: MEANS_OF_TRANSPORT, nullable: true })
  @IsOptional()
  @IsIn(MEANS_OF_TRANSPORT)
  secondTransport?: MeansOfTransport | null

  @ApiPropertyOptional({ type: String, nullable: true, example: '8050 Zürich, Birchstrasse 155' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  secondWorkplace?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, example: '01.11.2024' })
  @IsOptional()
  @Matches(GERMAN_DATE_PATTERN)
  secondFrom?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, example: '31.12.2024' })
  @IsOptional()
  @Matches(GERMAN_DATE_PATTERN)
  secondTo?: string | null

  @ApiPropertyOptional({ type: Number, nullable: true, example: 205, description: 'Days the first place of work was actually visited on this way; replaces the days derived from working days less days off (ADR-0093). Omitted keeps what is stored.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(366)
  travelDays?: number | null

  @ApiPropertyOptional({ type: Number, nullable: true, example: 40, description: 'Days actually travelled on the second way.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(366)
  secondTravelDays?: number | null

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'The user confirmed that `oneWayKm` is the shortest road connection (§ 9 Abs. 1 Nr. 4 Satz 4 EStG).' })
  @IsOptional()
  @IsBoolean()
  shortestRouteConfirmed?: boolean | null

  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'The same confirmation for `secondOneWayKm`.' })
  @IsOptional()
  @IsBoolean()
  secondShortestRouteConfirmed?: boolean | null
}

export class WorkdaysDto {
  @ApiProperty({ type: Number }) weekdays!: number
  @ApiProperty({ type: Number }) workdays!: number
  @ApiProperty({ type: Number }) commuteDays!: number
}

export class CommuteResponseDto {
  @ApiProperty({ type: () => CommuteInputsDto, nullable: true })
  inputs!: CommuteInputsDto | null

  @ApiProperty({ type: () => WorkdaysDto, nullable: true })
  workdays!: WorkdaysDto | null

  @ApiProperty({ ...moneyUnit('cent'), type: Number, nullable: true, description: 'Entfernungspauschale in whole euros; null until distance and means of travel are known.' })
  commuterAllowance!: number | null
}
