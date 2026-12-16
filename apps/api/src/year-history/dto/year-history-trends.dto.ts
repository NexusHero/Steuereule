import { moneyCount, moneyUnit } from '../../common/money-unit.js'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { RangeDto } from '../../tax-estimate/dto/tax-estimate.dto.js'

// ADR-0120: the insights across the years, an addition of `GET /v1/verlauf`. A union of the core is one flat
// class here: only the fields of its kind are set, the rest are absent.

export class TaxRatePartsDto {
  @ApiProperty({ type: Number, description: 'Percentage points: the tariff of the new year on the old taxable income.' }) tariff!: number
  @ApiProperty({ type: Number, description: 'Percentage points: the new income, with the old deductions.' }) income!: number
  @ApiProperty({ type: Number, description: 'Percentage points: the new deductions.' }) deductions!: number
  @ApiProperty({ type: Number, description: 'Percentage points: what the tariff cannot explain (a Bescheid tax that differs from the tariff on its taxable income); 0 when it does.' }) other!: number
}

export class TaxRateStepDto {
  @ApiProperty({ enum: ['start', 'tariff', 'income', 'deductions'], description: 'The fixed order of the derivation.' }) step!: 'start' | 'tariff' | 'income' | 'deductions'
  @ApiProperty({ type: Number, description: 'The tariff-based average rate in % after the step.' }) rate!: number
}

export class TaxRateSplitDto {
  @ApiProperty({ enum: ['split', 'none'] }) kind!: 'split' | 'none'
  @ApiPropertyOptional({ enum: ['kein-vorjahr', 'veranlagungsart-gewechselt', 'jahre-nicht-aufeinanderfolgend', 'kein-einkommen', 'kein-tarif'], description: 'kind `none`: why there is no split.' })
  reason?: 'kein-vorjahr' | 'veranlagungsart-gewechselt' | 'jahre-nicht-aufeinanderfolgend' | 'kein-einkommen' | 'kein-tarif'
  @ApiPropertyOptional({ type: Number }) fromYear?: number
  @ApiPropertyOptional({ type: Number }) toYear?: number
  @ApiPropertyOptional({ enum: ['einzel', 'zusammen'] }) filingType?: 'einzel' | 'zusammen'
  @ApiPropertyOptional({ type: Number, description: 'The Bescheid’s average tax rate in %, tax ÷ gross, of the year before.' }) rateFrom?: number
  @ApiPropertyOptional({ type: Number }) rateTo?: number
  @ApiPropertyOptional({ type: Number, description: 'rateTo − rateFrom in percentage points; the four parts add up to it exactly.' }) change?: number
  @ApiPropertyOptional({ ...moneyUnit('percent'), type: TaxRatePartsDto }) parts?: TaxRatePartsDto
  @ApiPropertyOptional({ type: [TaxRateStepDto] }) steps?: TaxRateStepDto[]
}

export class TaxRateTrendDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: TaxRateSplitDto }) split!: TaxRateSplitDto
}

export class RealValueDto {
  @ApiProperty({ enum: ['bescheid', 'schaetzung'], description: 'An exact figure stays exact, an estimate stays a range.' }) tier!: 'bescheid' | 'schaetzung'
  @ApiPropertyOptional({ ...moneyCount('cent') }) value?: number
  @ApiPropertyOptional({ type: RangeDto }) range?: RangeDto
  @ApiProperty({ type: Number, description: 'The year whose prices the figure is in.' }) referenceYear!: number
}

export class RealYearDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: RealValueDto, nullable: true, description: 'Null for an open year or a year without a final index.' }) brutto!: RealValueDto | null
  @ApiProperty({ type: RealValueDto, nullable: true }) netto!: RealValueDto | null
}

export class RealFiguresDto {
  @ApiProperty({ type: String, description: 'Table and publisher of the price index.' }) source!: string
  @ApiProperty({ type: Number }) dataYear!: number
  @ApiProperty({ type: Number }) referenceYear!: number
  @ApiProperty({ type: [RealYearDto] }) years!: RealYearDto[]
}

export class ColdProgressionDto {
  @ApiProperty({ enum: ['computed', 'none'] }) kind!: 'computed' | 'none'
  @ApiPropertyOptional({ enum: ['veranlagungsart-gewechselt', 'jahre-nicht-aufeinanderfolgend', 'kein-index', 'kein-tarif'] }) reason?: 'veranlagungsart-gewechselt' | 'jahre-nicht-aufeinanderfolgend' | 'kein-index' | 'kein-tarif'
  @ApiPropertyOptional({ type: Number, description: 'The price change between the two years in %.' }) priceChange?: number
  @ApiPropertyOptional({ ...moneyCount('cent'), description: 'The old taxable income raised by the price change, taxed under the new tariff.' }) taxAtNewTariff?: number
  @ApiPropertyOptional({ ...moneyCount('cent'), description: 'The old tax raised by the price change.' }) taxRaised?: number
  @ApiPropertyOptional({ ...moneyCount('cent'), description: 'taxAtNewTariff − taxRaised.' }) amount?: number
}

export class ColdProgressionTrendDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: ColdProgressionDto }) result!: ColdProgressionDto
}

export class CoupleAdvantageDto {
  @ApiProperty({ enum: ['exact', 'range'] }) kind!: 'exact' | 'range'
  @ApiPropertyOptional({ ...moneyCount('cent') }) value?: number
  @ApiPropertyOptional({ type: RangeDto }) range?: RangeDto
}

export class CoupleAdvantagePointDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ enum: ['einzel', 'zusammen'] }) filedAs!: 'einzel' | 'zusammen'
  @ApiProperty({ type: Boolean }) approximate!: boolean
  @ApiProperty({ type: CoupleAdvantageDto, description: 'Two single returns minus the joint one; positive: the joint return is cheaper.' }) advantage!: CoupleAdvantageDto
  @ApiProperty({ enum: ['zusammen', 'einzel', 'gleich', 'offen'] }) better!: 'zusammen' | 'einzel' | 'gleich' | 'offen'
}

export class CoupleUnavailableDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ enum: ['unvollstaendig', 'tarif-fehlt'] }) reason!: 'unvollstaendig' | 'tarif-fehlt'
}

export class CoupleAdvantageSeriesDto {
  @ApiProperty({ type: [CoupleAdvantagePointDto] }) points!: CoupleAdvantagePointDto[]
  @ApiProperty({ type: [CoupleUnavailableDto] }) unavailable!: CoupleUnavailableDto[]
}

export class RefundWaitDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: Number, description: 'Whole months the refund lay with the tax office.' }) months!: number
  @ApiProperty({ type: String, example: '2023-07-01', description: 'The middle of the tax year.' }) from!: string
  @ApiProperty({ type: String, example: '2024-09-14', description: 'The day of the Bescheid.' }) to!: string
}

export class AllowanceHintDto {
  @ApiProperty({ ...moneyCount('cent'), description: 'Work expenses above the Arbeitnehmer-Pauschbetrag.' }) excess!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The income tax that excess saved.' }) taxSaved!: number
  @ApiProperty({ type: Boolean, description: 'More than half of the refund.' }) mostOfRefund!: boolean
  @ApiProperty({ type: Boolean, description: 'Show the hint on the Freibetrag (§ 39a EStG).' }) suggestAllowance!: boolean
}

export class RefundWaitTrendDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: RefundWaitDto }) wait!: RefundWaitDto
  @ApiProperty({ type: AllowanceHintDto, nullable: true }) allowanceHint!: AllowanceHintDto | null
}

export class UnusualPositionDto {
  @ApiProperty({ type: String, example: 'arbeitsmittel', description: 'A position id of the Bescheid-Abgleich.' }) position!: string
  @ApiProperty({ ...moneyCount('cent') }) value!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The median of the same position in the earlier years with a value.' }) median!: number
  @ApiProperty({ type: [Number], description: 'The earlier years the median was taken over.' }) basedOnYears!: number[]
}

export class UnusualYearDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: [UnusualPositionDto] }) positions!: UnusualPositionDto[]
}

export class StatisticsClassDto {
  @ApiProperty({ ...moneyCount('cent') }) lowerBoundEur!: number
  @ApiProperty({ ...moneyCount('cent'), nullable: true }) upperBoundEur!: number | null
}

export class StatisticsHintDto {
  @ApiProperty({ enum: ['A', 'B'] }) person!: 'A' | 'B'
  @ApiProperty({ ...moneyCount('cent') }) grossWage!: number
  @ApiProperty({ ...moneyCount('cent') }) workExpenses!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The average work expenses of the class of the person’s gross wage.' }) average!: number
  @ApiProperty({ type: StatisticsClassDto, name: 'class' }) class!: StatisticsClassDto
}

export class StatisticsYearDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: String, description: 'Table code and report of the Destatis statistics.' }) source!: string
  @ApiProperty({ type: Number, description: 'The year of the statistics.' }) dataYear!: number
  @ApiProperty({ type: [StatisticsHintDto], description: 'Only persons whose work expenses lie below the class average.' }) hints!: StatisticsHintDto[]
}

export class OwlBalanceDto {
  @ApiProperty({ type: String, example: '2026-12-03', description: 'The day of the first confirmed owl draft: „seit“.' }) since!: string
  @ApiProperty({ type: RangeDto, description: 'The sum of the effects as estimated when the user confirmed each draft: a range, from the lower and from the upper end of each estimate.' }) sum!: RangeDto
  @ApiProperty({ type: Number }) count!: number
}

export class BalanceSumDto {
  @ApiProperty({ ...moneyCount('cent') }) sum!: number
  @ApiProperty({ type: [Number] }) years!: number[]
}

export class BalanceEstimateDto {
  @ApiProperty({ type: RangeDto }) range!: RangeDto
  @ApiProperty({ type: [Number] }) years!: number[]
}

export class TaxBalanceDto {
  @ApiProperty({ type: BalanceSumDto, description: 'Income tax by Bescheid, exact.' }) incomeTaxAssessed!: BalanceSumDto
  @ApiProperty({ type: BalanceEstimateDto, nullable: true, description: 'Income tax of the years without a Bescheid, as a range; never added to the exact sum.' }) incomeTaxEstimated!: BalanceEstimateDto | null
  @ApiProperty({ type: BalanceSumDto }) refundsReceived!: BalanceSumDto
  @ApiProperty({ type: BalanceSumDto, description: 'Nachzahlungen as a positive sum.' }) backPayments!: BalanceSumDto
  @ApiProperty({ type: [Number], description: 'Years with neither a Bescheid nor an estimate.' }) yearsWithoutFigures!: number[]
  @ApiProperty({ type: OwlBalanceDto, nullable: true, description: 'Null before the first confirmed owl draft: earlier years show no owl value.' }) owl!: OwlBalanceDto | null
}

export class PensionWhatIfDto {
  @ApiProperty({ ...moneyCount('cent'), description: 'The extra amount paid in: 1.000 €, at most the room.' }) extraEur!: number
  @ApiProperty({ type: RangeDto, description: 'What it would save, a range over the taxable income’s range.' }) saving!: RangeDto
}

export class PensionRoomDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: String, enum: ['A', 'B'], nullable: true, description: 'Whose filing, for two single returns (each has its own cap); null for the joint one.' }) person!: 'A' | 'B' | null
  @ApiProperty({ type: Boolean, description: 'The year is still open: the what-if is shown.' }) open!: boolean
  @ApiProperty({ ...moneyCount('cent'), description: 'The cap of § 10 Abs. 3 EStG: doubled for every joint return (Satz 2).' }) cap!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The basic provisions entered.' }) entered!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'What is left under the cap.' }) room!: number
  @ApiProperty({ type: PensionWhatIfDto, nullable: true }) whatIf!: PensionWhatIfDto | null
}

export class PensionRoomUnavailableDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: String, enum: ['A', 'B'], nullable: true }) person!: 'A' | 'B' | null
  @ApiProperty({ enum: ['partner-unbekannt'], description: 'The partner’s contributions are not known, so no room is shown: it would be overstated.' }) reason!: 'partner-unbekannt'
}

/** ADR-0120: the insights across the years. */
// ADR-0126: the six analyses of a Bescheid year.

export class ExtraThousandDto {
  @ApiProperty({ ...moneyCount('cent') }) incomeTaxEur!: number
  @ApiProperty({ ...moneyCount('cent') }) soliEur!: number
  @ApiProperty({ ...moneyCount('cent') }) churchTaxEur!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'Social contributions on the extra gross.' }) socialEur!: number
  @ApiProperty({ enum: ['grenzen', 'durchschnitt'], description: '`grenzen`: with the ceilings of the insurances. `durchschnitt`: at the person’s average rate, because the year’s ceilings are not on record; above a ceiling the real figure is lower.' })
  socialBasis!: 'grenzen' | 'durchschnitt'
  @ApiProperty({ ...moneyCount('cent'), nullable: true, description: 'How much of the extra gross the higher Vorsorgeaufwendungen keep out of the tax (§ 10 EStG); null while the person’s provision lines are not on record, the tax is then on all of it.' })
  provisionDeductionEur!: number | null
  @ApiProperty({ ...moneyCount('cent'), description: 'The extra gross the figure is for (1.000 €).' }) extraEur!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'What of the extra gross stays net.' }) netEur!: number
}

export class PersonExtraThousandDto {
  @ApiProperty({ enum: ['A', 'B'] }) person!: 'A' | 'B'
  @ApiProperty({ type: ExtraThousandDto }) result!: ExtraThousandDto
}

export class ReductionStepDto {
  @ApiProperty({ enum: ['pauschbetrag', 'werbungskosten', 'vorsorge', 'sonderausgaben', 'aussergewoehnlich', 'kinderfreibetrag', 'splitting', 'steuerermaessigung'], description: 'In the order of the law.' })
  key!: 'pauschbetrag' | 'werbungskosten' | 'vorsorge' | 'sonderausgaben' | 'aussergewoehnlich' | 'kinderfreibetrag' | 'splitting' | 'steuerermaessigung'
  @ApiProperty({ ...moneyCount('cent'), description: 'The tax the step saved, in EUR.' }) amountEur!: number
  @ApiProperty({ enum: ['bescheid', 'erklaerung'], description: '`erklaerung`: the Bescheid has no line for it, the figure is as declared.' }) source!: 'bescheid' | 'erklaerung'
}

export class ReductionWaterfallDto {
  @ApiProperty({ ...moneyCount('cent'), description: 'The tax without any of the steps: the assessed tax plus all steps.' }) withoutReductionsEur!: number
  @ApiProperty({ type: [ReductionStepDto] }) steps!: ReductionStepDto[]
  @ApiProperty({ ...moneyCount('cent'), description: 'The Bescheid’s festgesetzte Einkommensteuer.' }) assessedTaxEur!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'What the entered items saved (Werbungskosten above the lump sum, other Sonderausgaben, agB, § 35a).' }) enteredSavingEur!: number
}

export class ExchangeRateEffectDto {
  @ApiProperty({ ...moneyCount('cent'), description: 'What the change of the rate moved the gross wage in euro by.' }) grossEur!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The employee’s contributions of the Lohnausweis, moved by the rate.' }) socialEur!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The German tax on that change, from the tariff at the Bescheid’s taxable income.' }) taxEur!: number
  @ApiProperty({ ...moneyCount('cent') }) netEur!: number
}

export class PersonExchangeRateEffectDto {
  @ApiProperty({ enum: ['A', 'B'] }) person!: 'A' | 'B'
  @ApiProperty({ type: Number, description: 'EUR per CHF this year.' }) rate!: number
  @ApiProperty({ type: Number, description: 'EUR per CHF the year before.' }) previousRate!: number
  @ApiProperty({ type: ExchangeRateEffectDto }) result!: ExchangeRateEffectDto
}

export class SavingPerHourDto {
  @ApiProperty({ type: Number, description: 'Active minutes measured for the year; 0 when none were.' }) activeMinutes!: number
  @ApiProperty({ ...moneyCount('cent') }) savingEur!: number
  @ApiProperty({ ...moneyCount('cent'), nullable: true, description: 'Null below 15 measured minutes.' }) perHourEur!: number | null
}

export class PersonRealNetDto {
  @ApiProperty({ enum: ['A', 'B', 'beide'], description: '`beide`: the household.' }) person!: 'A' | 'B' | 'beide'
  @ApiProperty({ ...moneyCount('cent'), description: 'The net wage of the year.' }) nominalEur!: number
  @ApiProperty({ ...moneyCount('cent'), description: 'The same net in the prices of `referenceYear`.' }) realEur!: number
  @ApiProperty({ type: Number }) referenceYear!: number
}

export class YearAnalysisDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ type: [PersonRealNetDto], description: 'The household’s and each person’s net, nominal and real; empty without a price index or an exact net.' }) realNet!: PersonRealNetDto[]
  @ApiProperty({ type: [PersonExtraThousandDto], description: 'Per person; empty without an exact gross wage and social contributions.' }) extraThousand!: PersonExtraThousandDto[]
  @ApiProperty({ type: ReductionWaterfallDto, nullable: true, description: 'Null when `waterfallMissing` says why.' }) waterfall!: ReductionWaterfallDto | null
  @ApiProperty({ type: String, enum: ['zweiErklaerungen', 'ohneWerte', 'tarifWeichtAb'], nullable: true, description: 'Why there is no waterfall: two single returns, a Bescheid without taxable income and tax, or a tariff that does not give the assessed tax (Progressionsvorbehalt, capital income in the tariff …).' })
  waterfallMissing!: 'zweiErklaerungen' | 'ohneWerte' | 'tarifWeichtAb' | null
  @ApiProperty({ type: [PersonExchangeRateEffectDto], description: 'Per person with a Swiss wage this year and the year before.' }) exchangeRate!: PersonExchangeRateEffectDto[]
  @ApiProperty({ type: SavingPerHourDto, nullable: true }) perHour!: SavingPerHourDto | null
}

export class YearTrendsDto {
  @ApiProperty({ type: [TaxRateTrendDto], description: 'Why the average tax rate changed, per Bescheid year.' }) taxRate!: TaxRateTrendDto[]
  @ApiProperty({ type: RealFiguresDto, nullable: true, description: 'Gross and net in the prices of the newest year with a final price index; null while no index is available.' }) real!: RealFiguresDto | null
  @ApiProperty({ type: [ColdProgressionTrendDto] }) coldProgression!: ColdProgressionTrendDto[]
  @ApiProperty({ type: CoupleAdvantageSeriesDto }) couples!: CoupleAdvantageSeriesDto
  @ApiProperty({ type: [RefundWaitTrendDto], description: 'Months a refund waited at the tax office, per Bescheid year.' }) refundWaits!: RefundWaitTrendDto[]
  @ApiProperty({ type: [UnusualYearDto], description: 'Positions of the open years that are unusual against the own earlier years.' }) unusualPositions!: UnusualYearDto[]
  @ApiProperty({ type: [StatisticsYearDto], description: 'Work expenses below the public average of the gross-wage class.' }) statistics!: StatisticsYearDto[]
  @ApiProperty({ type: TaxBalanceDto }) balance!: TaxBalanceDto
  @ApiProperty({ type: [PensionRoomDto] }) pensionRoom!: PensionRoomDto[]
  @ApiProperty({ type: [PensionRoomUnavailableDto], description: 'Years without a room: the partner’s contributions are not known.' }) pensionRoomUnavailable!: PensionRoomUnavailableDto[]
  @ApiProperty({ type: [YearAnalysisDto], description: 'The six analyses of every Bescheid year (ADR-0126).' }) analysis!: YearAnalysisDto[]
}
