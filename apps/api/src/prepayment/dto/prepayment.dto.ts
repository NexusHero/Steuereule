import { type Cents, WHOLE_EURO } from '@steuereule/core'
import { moneyUnit, moneyCount } from '../../common/money-unit.js'
import { ApiProperty } from '@nestjs/swagger'
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, Min, IsOptional, Matches, ValidateBy } from 'class-validator'
import { RangeDto } from '../../tax-estimate/dto/tax-estimate.dto.js'

const AMOUNTS = 'Whole euros per due date (10.3., 10.6., 10.9., 10.12.): income tax with Soli and church tax; null = not entered.'

/** The PUT body: the notice on prepayments of the year as the user transcribed it (ADR-0119). */
export class PutPrepaymentNoticeDto {
  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'Confirm replacing this paid interview amount with the total of this exact saved notice. Omit to keep a manual amount.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  replacePaidEur?: Cents

  @ApiProperty({ type: String, nullable: true, example: '2025-11-14', description: 'The date printed on the notice (ISO yyyy-mm-dd), or null.' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  noticeDate!: string | null

  @ApiProperty({ ...moneyUnit('cent'), type: 'array', items: { type: 'integer', nullable: true }, minItems: 4, maxItems: 4, example: [2500, 2500, 2500, 2500], description: AMOUNTS })
  @IsArray()
  @ArrayMinSize(4)
  @ArrayMaxSize(4)
  @ValidateBy({
    name: 'quarterlyPayment',
    validator: {
      validate: (value: unknown) => value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value % WHOLE_EURO === 0 && value >= 0 && value <= 10_000_000_000),
      defaultMessage: () => 'Each quarter must be null or 0 to 100,000,000 whole EUR (0 to 10,000,000,000 cents in steps of 100).',
    },
  }, { each: true })
  amountsEur!: (Cents | null)[]
}

export class PrepaymentNoticeDto {
  @ApiProperty({ type: String, nullable: true, description: 'The date printed on the notice (ISO yyyy-mm-dd), or null.' })
  noticeDate!: string | null

  @ApiProperty({ ...moneyUnit('cent'), type: 'array', items: { type: 'integer', nullable: true }, description: AMOUNTS })
  amountsEur!: (Cents | null)[]
}

export class PrepaymentDateDto {
  @ApiProperty({ type: String, example: '2026-06-10' })
  date!: string

  @ApiProperty({ ...moneyCount('cent'), description: 'Set by the notice, whole euros.' })
  fixedEur!: Cents

  @ApiProperty({ ...moneyCount('cent'), description: 'After the proposed adjustment, whole euros.' })
  proposedEur!: Cents

  @ApiProperty({ type: Boolean, description: 'False for a due date that has come: its amount stays as set.' })
  open!: boolean
}

export class PrepaymentProposalDto {
  @ApiProperty({
    enum: ['open', 'none', 'reduce', 'increase'],
    description: '`open`: nothing to compare yet (see reason). `none`: no adjustment (see reason). `reduce` / `increase`: Herabsetzung / Erhöhung (§ 37 Abs. 3 EStG).',
  })
  kind!: 'open' | 'none' | 'reduce' | 'increase'

  @ApiProperty({
    enum: ['no-notice', 'amounts-missing', 'estimate-open', 'church-tax-open', 'year-just-started', 'range-covers', 'below-threshold', 'no-date-left'],
    required: false,
    description: 'Why there is no proposal (kinds open and none).',
  })
  reason?: 'no-notice' | 'amounts-missing' | 'estimate-open' | 'church-tax-open' | 'year-just-started' | 'range-covers' | 'below-threshold' | 'no-date-left'

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'The prepayments of the year as set, whole euros.' })
  fixedEur?: Cents

  @ApiProperty({ type: () => RangeDto, required: false, description: 'The tax the prepayments should cover, by the estimate (income tax, Soli, church tax after the withheld taxes).' })
  expectedTax?: RangeDto

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'The prepayments of the year after the adjustment, whole euros.' })
  targetEur?: Cents

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'targetEur − fixedEur; negative for a reduction.' })
  differenceEur?: Cents

  @ApiProperty({ type: Boolean, required: false, description: 'Under 400 € a year no prepayments are set (§ 37 Abs. 5 EStG).' })
  belowMinimum?: boolean

  @ApiProperty({ type: () => PrepaymentDateDto, isArray: true, required: false })
  dates?: PrepaymentDateDto[]
}

export class PrepaymentReasonDto {
  @ApiProperty({ type: String })
  label!: string

  @ApiProperty({ ...moneyCount('cent'), description: 'Whole euros.' })
  amountEur!: Cents
}

export class PrepaymentStateDto {
  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'Paid amount retained in the interview if it differs from the complete notice. May be zero.' })
  paidInInterviewEur?: Cents

  @ApiProperty({ ...moneyCount('cent'), required: false, description: 'Total of the four dates when it differs from the paid interview amount.' })
  noticeTotalEur?: Cents

  @ApiProperty({ type: Number, example: 2026 })
  year!: number

  @ApiProperty({ type: () => PrepaymentNoticeDto, nullable: true })
  notice!: PrepaymentNoticeDto | null

  @ApiProperty({ type: String, example: '2026-06-10', description: 'The next due date of § 37 Abs. 1 EStG from today.' })
  nextDueDate!: string

  @ApiProperty({ type: Number, nullable: true, description: 'The months of the book projected to twelve (ADR-0119); null without a projection.' })
  projectedFromMonths!: number | null

  @ApiProperty({ type: () => PrepaymentProposalDto })
  proposal!: PrepaymentProposalDto

  @ApiProperty({ type: () => PrepaymentReasonDto, isArray: true })
  reasons!: PrepaymentReasonDto[]

  @ApiProperty({ type: String, nullable: true, description: 'The application to adjust the prepayments, German, with blanks; null without a proposal.' })
  letter!: string | null
}
