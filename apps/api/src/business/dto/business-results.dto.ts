import { moneyCount, moneyUnit } from '../../common/money-unit.js'
// Typed wire shapes of the derived results (ADR-0101): closing, VAT, trade tax, losses, assets, catalogues,
// and the profile/mapping inputs the app edits. Both Cents and legacy Eur fields carry cents internally.
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator'
import { BANK_CSV_PRESETS, CATALOG_PROFESSIONS, CHURCH_CODES, FREE_ACTIVITIES, USEFUL_LIVES, type ChurchCode, type Cents } from '@steuereule/core'
import type { InputVatCorrectionLine, PayrollOverview, VatPrepaymentOverview } from '../views.js'

export const ASSET_CATEGORIES = Object.keys(USEFUL_LIVES) as (keyof typeof USEFUL_LIVES)[]
const AMOUNT = { ...moneyCount('cent'), description: 'Euros.' } as const
const CENTS = { ...moneyUnit('minor'), type: 'integer', description: 'Integer cents.' } as const
const BY_KEY = { ...moneyUnit('minor'), type: 'object', additionalProperties: { type: 'number' } } as const

// ---------------------------------------------------------------------------------------------------
// Errors and integrity

export class BookIntegrityDto {
  @ApiProperty({ type: Boolean, description: 'false: the hash chain or an entry is not as logged — shown to the user, exports refuse.' })
  ok!: boolean

  @ApiPropertyOptional({ type: String, description: 'German reason when ok is false.' })
  reason?: string | undefined

  @ApiPropertyOptional({ type: Number })
  firstBadSeq?: number | undefined
}

/**
 * Every error of the path. Business rules answer `{ statusCode, error, code, message }` (German message for
 * the user, a stable code for the app). A body that fails the DTO validation answers 400 with `fields` instead.
 */
export class BusinessErrorDto {
  @ApiProperty({ type: Number, example: 409 }) statusCode!: number
  @ApiPropertyOptional({ type: String, example: 'Conflict' }) error?: string | undefined
  @ApiPropertyOptional({ type: String, example: 'BOOK_INTEGRITY_BROKEN', description: 'Stable error code (absent only for a DTO validation 400, which carries `fields`).' })
  code?: string | undefined
  @ApiPropertyOptional({ type: String, example: 'Buchung 3 weicht vom Protokoll ab.', description: 'German, shown to the user.' })
  message?: string | undefined
  @ApiPropertyOptional({ type: Object, description: 'DTO validation only: the fields and their constraint.' })
  fields?: Record<string, unknown> | undefined
}

// ---------------------------------------------------------------------------------------------------
// Inputs the app edits

export class ProfessionAnswersDto {
  @ApiPropertyOptional({ enum: ['freiberuf', 'gewerbe'], nullable: true, description: 'What the last assessment said (Anlage S or G); null when there is none.' })
  @IsOptional() @IsIn(['freiberuf', 'gewerbe', null]) priorAssessment?: 'freiberuf' | 'gewerbe' | null | undefined
  @ApiPropertyOptional({ enum: CATALOG_PROFESSIONS, nullable: true, description: 'Katalogberuf of § 18 Abs. 1 Nr. 1 EStG (core CATALOG_PROFESSIONS).' })
  @IsOptional() @IsIn([...CATALOG_PROFESSIONS, null]) catalogProfession?: (typeof CATALOG_PROFESSIONS)[number] | null | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Comparable to a Katalogberuf in training and work (ähnlicher Beruf).' })
  @IsOptional() @IsBoolean() similarToCatalogProfession?: boolean | undefined
  @ApiPropertyOptional({ enum: FREE_ACTIVITIES, nullable: true, description: 'A free activity (wissenschaftlich, künstlerisch, …).' })
  @IsOptional() @IsIn([...FREE_ACTIVITIES, null]) freeActivity?: (typeof FREE_ACTIVITIES)[number] | null | undefined
  // The four yes/no questions: one not answered yet counts as „Nein“ for the suggestion.
  @ApiPropertyOptional({ type: Boolean, description: 'The work rests on own expert knowledge; absent = Nein.' }) @IsOptional() @IsBoolean() ownExpertWork?: boolean | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Employs qualified staff; absent = Nein.' }) @IsOptional() @IsBoolean() employsQualifiedStaff?: boolean | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Leads the staff personally and answers for each job; absent = Nein.' }) @IsOptional() @IsBoolean() leadsPersonally?: boolean | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Trades goods or runs a shop beside the profession; absent = Nein.' }) @IsOptional() @IsBoolean() tradesGoods?: boolean | undefined
}

export class FinancingComponentsDto {
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 a GewStG: Entgelte für Schulden, euros.' }) @IsOptional() @IsInt() @Min(0) debtChargesEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 b: Renten und dauernde Lasten, euros.' }) @IsOptional() @IsInt() @Min(0) annuitiesEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 c: Gewinnanteile stiller Gesellschafter, euros.' }) @IsOptional() @IsInt() @Min(0) silentPartnerSharesEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 d: Miete/Leasing beweglicher Wirtschaftsgüter, euros.' }) @IsOptional() @IsInt() @Min(0) rentMovableEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 d: dieselbe für E-Fahrzeuge und Fahrräder, euros.' }) @IsOptional() @IsInt() @Min(0) rentMovableLowEmissionEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 e: Miete/Pacht unbeweglicher Wirtschaftsgüter, euros.' }) @IsOptional() @IsInt() @Min(0) rentImmovableEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '§ 8 Nr. 1 f: Lizenzen und Konzessionen, euros.' }) @IsOptional() @IsInt() @Min(0) licencesEur?: Cents | undefined
}

export class TradeTaxInputsDto {
  @ApiPropertyOptional({ type: FinancingComponentsDto, nullable: true }) @IsOptional() @ValidateNested() @Type(() => FinancingComponentsDto) financing?: FinancingComponentsDto | null | undefined
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'Further additions (§ 8 Nr. 4–12 GewStG), euros.' }) @IsOptional() @IsInt() @Min(0) otherAdditionsEur?: Cents | null | undefined
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'Einheitswert of the business land for § 9 Nr. 1 GewStG, euros.' }) @IsOptional() @IsInt() @Min(0) einheitswertEur?: Cents | null | undefined
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'Further deductions (§ 9 Nr. 2–10), euros.' }) @IsOptional() @IsInt() @Min(0) otherDeductionsEur?: Cents | null | undefined
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'Gewerbeverlust carried forward (§ 10a GewStG), euros.' }) @IsOptional() @IsInt() @Min(0) lossCarriedForwardEur?: Cents | null | undefined
}

export class LossFactsDto {
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'Verbleibender Verlustvortrag of the last Feststellungsbescheid, euros.' }) @IsOptional() @IsInt() @Min(0) carriedForwardEur?: Cents | null | undefined
  @ApiPropertyOptional({ type: Boolean, nullable: true, description: '§ 10d Abs. 1 Satz 5: waive the Rücktrag (as a whole).' }) @IsOptional() @IsBoolean() waiveCarryBack?: boolean | null | undefined
  @ApiPropertyOptional({ ...moneyUnit('cent'), type: 'array', items: { type: 'integer' }, nullable: true, description: 'What the GdE of the year before and the second year before still offers, euros: [y−1, y−2].' })
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(2) @IsInt({ each: true }) roomEur?: readonly [Cents, Cents] | null | undefined
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'A later year’s loss carried back into this year, euros.' }) @IsOptional() @IsInt() @Min(0) carriedBackEur?: Cents | null | undefined
}

export class PartnershipShareDto {
  @ApiProperty({ type: String }) @IsString() @MaxLength(200) name!: string
  @ApiProperty({ enum: ['freiberuf', 'gewerbe'] }) @IsIn(['freiberuf', 'gewerbe']) kind!: 'freiberuf' | 'gewerbe'
  @ApiProperty({ ...AMOUNT, description: 'Share of the profit per Feststellungsbescheid, euros (negative for a loss).' }) @IsInt() profitEur!: Cents
  @ApiPropertyOptional({ ...AMOUNT, description: 'Share of the Gewerbesteuer-Messbetrag (§ 35), euros.' }) @IsOptional() @IsInt() baseAmountEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: 'Share of the Gewerbesteuer actually due (§ 35), euros.' }) @IsOptional() @IsInt() tradeTaxEur?: Cents | undefined
}

/** A CSV column: by header name (`nth` for a repeated header, 1 = first) or by position (`index`, 0 = first). */
export class CsvColumnDto {
  @ApiPropertyOptional({ type: String, example: 'Buchungstag' }) @IsOptional() @IsString() @MaxLength(100) name?: string | undefined
  @ApiPropertyOptional({ type: Number, example: 2, description: 'Which occurrence of a repeated header name, 1 = first.' }) @IsOptional() @IsInt() @Min(1) nth?: number | undefined
  @ApiPropertyOptional({ type: Number, example: 1, description: 'Column position in the header row, 0 = first; used when `name` is not given.' }) @IsOptional() @IsInt() @Min(0) @Max(200) index?: number | undefined
}

/** The column mapping of a bank CSV no preset fits (core CsvMapping). */
export class CsvMappingDto {
  @ApiProperty({ enum: [';', ',', '\t'] }) @IsIn([';', ',', '\t']) delimiter!: ';' | ',' | '\t'
  @ApiProperty({ enum: [',', '.'], description: 'Decimal separator of the amounts.' }) @IsIn([',', '.']) decimal!: ',' | '.'
  @ApiProperty({ enum: ['DD.MM.YYYY', 'DD.MM.YY', 'YYYY-MM-DD'] }) @IsIn(['DD.MM.YYYY', 'DD.MM.YY', 'YYYY-MM-DD']) dateFormat!: 'DD.MM.YYYY' | 'DD.MM.YY' | 'YYYY-MM-DD'
  @ApiProperty({ type: CsvColumnDto }) @ValidateNested() @Type(() => CsvColumnDto) bookingDate!: CsvColumnDto
  @ApiPropertyOptional({ type: CsvColumnDto }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) valueDate?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto, description: 'One signed amount column; or `debit` and `credit`.' }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) amount?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto, description: 'Unsigned debit (Soll) column, with `credit`.' }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) debit?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto, description: 'Unsigned credit (Haben) column, with `debit`.' }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) credit?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) counterpartyName?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) counterpartyIban?: CsvColumnDto | undefined
  @ApiProperty({ type: [CsvColumnDto], description: 'One or more columns, joined with a space.' }) @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => CsvColumnDto) reference!: readonly CsvColumnDto[]
  @ApiPropertyOptional({ type: CsvColumnDto }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) currency?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) endToEndId?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: CsvColumnDto }) @IsOptional() @ValidateNested() @Type(() => CsvColumnDto) accountIban?: CsvColumnDto | undefined
  @ApiPropertyOptional({ type: String, example: 'EUR' }) @IsOptional() @Matches(/^[A-Z]{3}$/) defaultCurrency?: string | undefined
}

// ---------------------------------------------------------------------------------------------------
// Catalogues

export class CatalogEntryDto {
  @ApiProperty({ type: String }) key!: string
  @ApiProperty({ type: String, description: 'German label.' }) label!: string
}

export class AssetCategoryDto {
  @ApiProperty({ enum: ASSET_CATEGORIES, description: 'Key of the official AfA table (core USEFUL_LIVES).' }) key!: string
  @ApiProperty({ type: String }) label!: string
  @ApiProperty({ type: Number, description: 'Useful life in years.' }) years!: number
  @ApiProperty({ type: String, description: 'The official source of the useful life.' }) source!: string
}

export class BusinessCataloguesDto {
  @ApiProperty({ type: [CatalogEntryDto], description: 'Katalogberufe the suggestion knows (`professionAnswers.catalogProfession`).' }) professions!: readonly CatalogEntryDto[]
  @ApiProperty({ type: [CatalogEntryDto], description: 'Free activities (`professionAnswers.freeActivity`).' }) freeActivities!: readonly CatalogEntryDto[]
  @ApiProperty({ type: [AssetCategoryDto], description: 'AfA-table categories (`category` of an asset).' }) assetCategories!: readonly AssetCategoryDto[]
  @ApiProperty({ enum: Object.keys(BANK_CSV_PRESETS), isArray: true, description: 'Bank CSV presets (`preset` of the bank import).' }) bankPresets!: readonly string[]
}

// ---------------------------------------------------------------------------------------------------
// Closing

export class EuerTotalsDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ ...BY_KEY, description: 'Per EuerKey, integer cents: Einnahmen for income keys, Ausgaben for the others.' }) byKey!: Record<string, number>
  @ApiProperty({ ...BY_KEY, description: 'The not (fully) deductible part per EuerKey, integer cents.' }) nonDeductible!: Record<string, number>
  @ApiProperty(CENTS) einnahmen!: number
  @ApiProperty(CENTS) ausgaben!: number
  @ApiProperty(CENTS) ueberschuss!: number
}

export class ProfitLineDto {
  @ApiProperty({ type: String, description: 'EuerKey.' }) key!: string
  @ApiProperty(AMOUNT) amountEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'What the profit counts of it, euros.' }) countedEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Signed effect on the profit, euros.' }) effectEur!: Cents
}

export class EuerProfitDto {
  @ApiProperty(AMOUNT) incomeEur!: Cents
  @ApiProperty(AMOUNT) expensesEur!: Cents
  @ApiProperty(AMOUNT) nonDeductibleEur!: Cents
  @ApiProperty(AMOUNT) profitBeforeIabEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Gewinn, euros (negative = Verlust).' }) profitEur!: Cents
  @ApiProperty({ type: [ProfitLineDto] }) lines!: readonly ProfitLineDto[]
  @ApiProperty({ type: [String], description: 'Restricted expenses entered as totals only; the user should check them.' }) openPoints!: readonly string[]
}

export class EuerClosingDto {
  @ApiProperty({ type: EuerTotalsDto }) totals!: EuerTotalsDto
  @ApiProperty({ type: EuerProfitDto }) profit!: EuerProfitDto
}

export class IncomeStatementDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ ...BY_KEY, description: 'Per § 275 HGB position (GuV.1 …), integer cents.' }) positions!: Record<string, number>
  @ApiProperty({ ...CENTS, description: 'Jahresüberschuss (+) or Jahresfehlbetrag (−), integer cents.' }) profit!: number
}

export class EquityDevelopmentDto {
  @ApiProperty(CENTS) opening!: number
  @ApiProperty(CENTS) deposits!: number
  @ApiProperty(CENTS) withdrawals!: number
  @ApiProperty(CENTS) profit!: number
  @ApiProperty(CENTS) closing!: number
}

export class BalanceSheetDto {
  @ApiProperty({ type: Number }) year!: number
  @ApiProperty({ ...BY_KEY, description: 'Aktiva per § 266 HGB position (A.I …), integer cents.' }) aktiva!: Record<string, number>
  @ApiProperty({ ...BY_KEY, description: 'Passiva per position (P.A …), integer cents.' }) passiva!: Record<string, number>
  @ApiProperty(CENTS) totalAktiva!: number
  @ApiProperty(CENTS) totalPassiva!: number
  @ApiProperty({ type: EquityDevelopmentDto }) equity!: EquityDevelopmentDto
  @ApiProperty(CENTS) profit!: number
}

export class ClosingBalanceDto {
  @ApiProperty({ type: String }) account!: string
  @ApiProperty({ enum: ['debit', 'credit'] }) side!: 'debit' | 'credit'
  @ApiProperty(CENTS) amount!: number
}

export class DraftLineDto {
  @ApiProperty({ type: String }) account!: string
  @ApiProperty({ enum: ['debit', 'credit'] }) side!: 'debit' | 'credit'
  @ApiProperty(CENTS) amount!: number
  @ApiPropertyOptional({ type: String }) taxKey?: string | undefined
}

export class OpeningEntryDto {
  @ApiProperty({ type: String }) date!: string
  @ApiProperty({ type: String }) documentNumber!: string
  @ApiProperty({ type: String }) text!: string
  @ApiProperty({ type: [DraftLineDto] }) lines!: readonly DraftLineDto[]
}

export class BilanzClosingDto {
  @ApiProperty({ type: IncomeStatementDto }) incomeStatement!: IncomeStatementDto
  @ApiProperty({ type: BalanceSheetDto }) balanceSheet!: BalanceSheetDto
  @ApiProperty({ type: [ClosingBalanceDto] }) closingBalances!: readonly ClosingBalanceDto[]
  @ApiProperty({ type: OpeningEntryDto, description: 'The Eröffnungsbilanz entry of the next year (`POST …/abschluss/eroeffnung` posts it).' }) openingEntry!: OpeningEntryDto
}

export class ClosingDto {
  @ApiProperty({ enum: ['euer', 'bilanz'] }) mode!: 'euer' | 'bilanz'
  @ApiProperty({ type: BookIntegrityDto }) integrity!: BookIntegrityDto
  @ApiProperty({ type: EuerClosingDto, nullable: true, description: 'Present for mode euer.' }) euer!: EuerClosingDto | null
  @ApiProperty({ type: BilanzClosingDto, nullable: true, description: 'Present for mode bilanz.' }) bilanz!: BilanzClosingDto | null
}

// ---------------------------------------------------------------------------------------------------
// Umsatzsteuer

export class NetByRateDto {
  @ApiPropertyOptional({ ...AMOUNT, description: '19 %, euros.' }) standard?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '7 %, euros.' }) reduced?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: '0 %, euros.' }) zero?: Cents | undefined
}

export class VatFiguresDto {
  @ApiPropertyOptional({ type: NetByRateDto }) intraEuAcquisitionNetEur?: NetByRateDto
  @ApiPropertyOptional(AMOUNT) reverseChargeEuServicesNetEur?: Cents
  @ApiPropertyOptional(AMOUNT) reverseChargeOtherNetEur?: Cents
  @ApiPropertyOptional(AMOUNT) reverseChargeEuServicesReducedNetEur?: Cents
  @ApiPropertyOptional(AMOUNT) reverseChargeOtherReducedNetEur?: Cents
  @ApiPropertyOptional(AMOUNT) euServicesNetEur?: Cents
  @ApiProperty({ type: NetByRateDto, description: 'Taxable net turnover per rate, euros.' }) taxableNetEur!: NetByRateDto
  @ApiProperty({ type: NetByRateDto, description: '§ 13b net fees received, euros.' }) reverseChargeNetEur!: NetByRateDto
  @ApiProperty(AMOUNT) taxFreeWithDeductionEur!: Cents
  @ApiProperty(AMOUNT) taxFreeWithoutDeductionEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Turnover as Kleinunternehmer, euros.' }) smallBusinessTurnoverEur!: Cents
  @ApiProperty(AMOUNT) inputVatEur!: Cents
}

export class OutputVatDto {
  @ApiProperty(AMOUNT) standard!: Cents
  @ApiProperty(AMOUNT) reduced!: Cents
  @ApiProperty(AMOUNT) zero!: Cents
}

export class VatResultDto {
  @ApiProperty({ type: OutputVatDto, description: 'Output VAT per rate, euros.' }) outputVat!: OutputVatDto
  @ApiProperty(AMOUNT) reverseChargeVatEur!: Cents
  @ApiProperty(AMOUNT) inputVatDeductibleEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'The Vorsteuerberichtigung of the year inside the VAT (§ 15a UStG): positive more input tax, negative to pay back.' }) inputVatCorrectionEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Umsatzsteuer of the year before the prepayments, euros.' }) vatOfYearEur!: Cents
  @ApiProperty(AMOUNT) prepaymentsEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Positive = Abschlusszahlung, negative = Erstattung, euros.' }) balanceEur!: Cents
}

export class SmallBusinessCheckDto {
  @ApiProperty({ type: Boolean, description: 'The § 19 UStG limits are kept by the book’s turnover.' }) eligible!: boolean
  @ApiProperty({ ...moneyCount('cent'), description: 'Limit for the year before (in the founding year: for the running year), euros.' }) priorYearLimitEur!: Cents
  @ApiProperty({ ...moneyCount('cent'), description: 'Limit for the running year, euros.' }) currentYearLimitEur!: Cents
  @ApiProperty({ enum: ['prior_year', 'current_year'], nullable: true, description: 'Which limit is crossed.' }) crossed!: 'prior_year' | 'current_year' | null
  @ApiProperty({ type: Boolean, description: 'The business started this year (§ 19 Abs. 2 UStG nF, Abschn. 19.1 Abs. 4 UStAE).' }) foundingYear!: boolean
  @ApiProperty({ type: Boolean, description: 'The turnover of the year before is known from its book.' }) priorYearKnown!: boolean
  @ApiProperty(AMOUNT) turnoverEur!: Cents
  @ApiProperty({ type: Boolean, description: 'False when the profile claims the rule although a limit is crossed.' }) matchesProfile!: boolean
  @ApiProperty({ type: String, nullable: true, description: 'From 2025: the date of the supply that passed the running year’s limit; it and every later one are taxed (§ 19 Abs. 1 Satz 1 UStG).' }) taxedFrom!: string | null
}

export class InputVatCorrectionLineDto implements InputVatCorrectionLine {
  @ApiProperty({ type: String }) assetId!: string
  @ApiProperty({ type: String }) label!: string
  @ApiProperty(AMOUNT) correctionEur!: Cents
  @ApiProperty({ type: Boolean, description: 'Above 6.000 € or in the year of a sale: already in the Voranmeldung (§ 44 Abs. 3 UStDV).' }) inPrepayment!: boolean
}

export class VatReturnDto {
  @ApiProperty({ type: VatFiguresDto }) figures!: VatFiguresDto
  @ApiProperty({ type: VatResultDto }) result!: VatResultDto
  @ApiProperty({ type: Boolean, description: 'Ist-Versteuerung allowed by the turnover of the year before (§ 20 UStG).' }) cashAccountingAllowed!: boolean
  @ApiProperty({ type: SmallBusinessCheckDto }) smallBusiness!: SmallBusinessCheckDto
  @ApiProperty({ type: [InputVatCorrectionLineDto], description: 'The § 15a corrections of the year per asset.' }) inputVatCorrections!: readonly InputVatCorrectionLineDto[]
}

// ---------------------------------------------------------------------------------------------------
// Gewerbesteuer

export class TradeTaxResultDto {
  @ApiProperty(AMOUNT) additionsEur!: Cents
  @ApiProperty(AMOUNT) deductionsEur!: Cents
  @ApiProperty(AMOUNT) tradeIncomeBeforeLossEur!: Cents
  @ApiProperty({ ...AMOUNT, description: '§ 10a GewStG: Gewerbeverlust (Fehlbetrag) of earlier years used this year, euros — why the Gewerbeertrag is below Gewinn + Hinzurechnungen − Kürzungen.' }) lossUsedEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Gewerbeverlust left to carry forward (§ 10a Satz 6), euros.' }) lossRemainingEur!: Cents
  @ApiProperty(AMOUNT) roundedTradeIncomeEur!: Cents
  @ApiProperty(AMOUNT) allowanceEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Steuermessbetrag, whole euros.' }) baseAmountEur!: Cents
  @ApiProperty({ type: Number, description: 'Hebesatz in percent.' }) multiplierPercent!: number
  @ApiProperty(AMOUNT) tradeTaxEur!: Cents
}

export class TradeTaxMultiplierDto {
  @ApiProperty({ type: Number, description: 'Hebesatz in percent.' }) percent!: number
  @ApiProperty({ enum: ['korrektur', 'tabelle'], description: 'The user’s correction or the official table.' }) source!: 'korrektur' | 'tabelle'
  @ApiProperty({ type: Number, nullable: true, description: 'The year of the table the value is from.' }) tableYear!: number | null
  @ApiProperty({ type: String, nullable: true }) note!: string | null
}

export class BookFinancingDto {
  @ApiProperty({ ...AMOUNT, description: 'Interest booked as expense (§ 8 Nr. 1 Buchst. a GewStG).' }) debtChargesEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Rent and leasing of movable assets, the car leasing included (Buchst. d).' }) rentMovableEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Rent of the premises, garage and parking space (Buchst. e).' }) rentImmovableEur!: Cents
}

export class TradeTaxDto {
  @ApiPropertyOptional({ type: TradeTaxInputsDto, description: 'Inputs used for this return, including financing from the ledger.' }) inputs?: TradeTaxInputsDto
  @ApiProperty({ enum: ['berechnet', 'offen', 'entfaellt'] }) status!: 'berechnet' | 'offen' | 'entfaellt'
  @ApiPropertyOptional({ ...AMOUNT, description: 'status berechnet: the Gewinn aus Gewerbebetrieb the return starts from, euros.' }) profitEur?: Cents | undefined
  @ApiPropertyOptional({ type: TradeTaxResultDto, description: 'status berechnet.' }) result?: TradeTaxResultDto | undefined
  @ApiPropertyOptional({ type: TradeTaxMultiplierDto, description: 'status berechnet.' }) multiplier?: TradeTaxMultiplierDto | undefined
  @ApiPropertyOptional({ type: [String], example: ['hebesatz'], description: 'status offen: what is missing.' }) missing?: readonly string[] | undefined
  @ApiPropertyOptional({ type: String, description: 'status entfaellt: why (German).' }) reason?: string | undefined
  @ApiPropertyOptional({ type: BookFinancingDto, description: 'status berechnet: the financing items as the book holds them, euros.' }) bookFinancing?: BookFinancingDto | undefined
  @ApiPropertyOptional({ enum: ['debtChargesEur', 'rentMovableEur', 'rentImmovableEur'], isArray: true, description: 'status berechnet: the items the user left open and the computation took from the book.' })
  fromBook?: readonly ('debtChargesEur' | 'rentMovableEur' | 'rentImmovableEur')[] | undefined
  @ApiProperty({ ...AMOUNT, nullable: true, description: 'The Gewerbeverlust the year before left (§ 10a Satz 6 GewStG) as the app computed it; null without a book that year. A suggestion: the Bescheid decides.' })
  priorYearLossRemainingEur!: Cents | null
}

// ---------------------------------------------------------------------------------------------------
// Verluste

export class LossRulesDto {
  @ApiProperty(AMOUNT) carryBackCapEur!: Cents
  @ApiProperty({ type: Number }) carryBackYears!: number
  @ApiProperty(AMOUNT) forwardBaseEur!: Cents
  @ApiProperty({ type: Number, description: 'Share above the Sockelbetrag, e.g. 0.7.' }) forwardRate!: number
}

export class LossYearDto {
  @ApiProperty(AMOUNT) carryBackDeductedEur!: Cents
  @ApiProperty(AMOUNT) carryForwardDeductedEur!: Cents
  @ApiProperty(AMOUNT) gdeAfterLossesEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'This year’s loss as a positive amount; 0 in a profit year.' }) newLossEur!: Cents
  @ApiProperty(AMOUNT) remainingCarryForwardEur!: Cents
}

export class CarryBackDto {
  @ApiProperty(AMOUNT) intoYearBeforeEur!: Cents
  @ApiProperty(AMOUNT) intoSecondYearBeforeEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'What goes forward into the Feststellung.' }) remainingEur!: Cents
}

export class LossesDto {
  @ApiProperty({ type: LossFactsDto }) facts!: LossFactsDto
  @ApiProperty({ type: LossRulesDto }) rules!: LossRulesDto
  @ApiProperty({ ...AMOUNT, description: 'The business profit of the year from the book, euros.' }) businessProfitEur!: Cents
  @ApiProperty({ type: LossYearDto }) year!: LossYearDto
  @ApiProperty({ type: CarryBackDto, nullable: true, description: 'Only in a loss year.' }) carryBack!: CarryBackDto | null
  @ApiProperty({ ...AMOUNT, nullable: true, description: 'The Verlustvortrag the year before ended with as the app computed it; null without a book that year. A suggestion: the Feststellungsbescheid decides.' })
  priorYearCarriedForwardEur!: Cents | null
}

// ---------------------------------------------------------------------------------------------------
// Anlagen

export class AssetRegisterColumnsDto {
  @ApiProperty(CENTS) acquisitionCost!: number
  @ApiProperty(CENTS) openingBookValue!: number
  @ApiProperty(CENTS) additions!: number
  @ApiProperty(CENTS) depreciation!: number
  @ApiProperty({ ...CENTS, description: 'Book value that left with a disposal in the year, integer cents.' }) disposals!: number
  @ApiProperty(CENTS) closingBookValue!: number
}

export class AssetRegisterRowDto extends AssetRegisterColumnsDto {
  @ApiProperty({ type: String, description: 'The asset id: the same id `POST …/anlagen/{anlageId}/abgang` takes.' }) id!: string
  @ApiProperty({ type: String }) label!: string
  @ApiProperty({ type: String, description: 'Asset account in the book’s chart.' }) account!: string
  @ApiProperty({ type: String }) acquisitionDate!: string
}

export class AssetRegisterDto {
  @ApiProperty({ type: [AssetRegisterRowDto] }) rows!: readonly AssetRegisterRowDto[]
  @ApiProperty({ type: AssetRegisterColumnsDto }) totals!: AssetRegisterColumnsDto
}

export class FixedAssetDto {
  @ApiProperty({ type: String, description: 'The id `POST …/anlagen/{anlageId}/abgang` takes.' }) id!: string
  @ApiProperty({ type: Number, description: 'Year of acquisition.' }) taxYear!: number
  @ApiProperty({ enum: ['A', 'B'] }) person!: 'A' | 'B'
  @ApiProperty({ type: String }) label!: string
  @ApiProperty({ type: String }) account!: string
  @ApiProperty({ type: String }) acquisitionDate!: string
  @ApiProperty({ ...CENTS, description: 'Net acquisition cost, integer cents.' }) acquisitionCost!: number
  @ApiProperty({ enum: ['linear', 'degressive', 'elektrofahrzeug', 'gwg', 'sofort', 'building', 'building_degressive'] }) method!: string
  @ApiProperty({ enum: ASSET_CATEGORIES, nullable: true }) category!: string | null
  @ApiProperty({ type: Number, nullable: true }) usefulLifeYears!: number | null
  @ApiPropertyOptional({ type: Boolean, description: 'Re-enter special depreciation before booking or exporting. This asset is excluded from register totals.' }) specialDepreciationNeedsReview?: boolean
  @ApiProperty({ type: String, nullable: true, description: 'JSON: { byYear: { [year]: cents }, costReduction: cents }.' }) specialDepreciation!: string | null
  @ApiProperty({ type: String, nullable: true, description: 'JSON: { date, proceedsCents }.' }) disposal!: string | null
  @ApiProperty({ type: String, nullable: true, description: 'JSON: { use, completed, applicationFiled?, constructionStarted?, contractSigned? } (§ 7 Abs. 4, 5a EStG).' }) buildingFacts!: string | null
  @ApiProperty({ type: String, nullable: true, description: 'JSON: { inputVatCents, originalShare, shareByYear, disposalShare? } (§ 15a UStG).' }) vatCorrection!: string | null
  @ApiPropertyOptional({ ...CENTS, nullable: true, description: 'In the register list: the input VAT of the purchase as its booking holds it; null without exactly one fitting entry.' }) acquisitionInputVatCents?: number | null | undefined
}

export class AssetsResponseDto {
  @ApiProperty({ type: AssetRegisterDto }) register!: AssetRegisterDto
  @ApiProperty({ type: [FixedAssetDto] }) records!: readonly FixedAssetDto[]
  @ApiProperty({ ...AMOUNT, nullable: true, description: 'The profit of the year before from its book (§ 7g Abs. 6 Nr. 1 EStG); null without that book.' }) priorYearProfitEur!: Cents | null
}

const CAR_CENTS = { ...moneyCount('cent'), description: 'Euros.' } as const

export class CompanyCarBookFactsDto {
  @ApiProperty({ enum: ['buch', 'mehrereFahrzeuge'], description: 'mehrereFahrzeuge: the register holds more than one Personenwagen, the Kfz accounts mix them.' }) kind!: 'buch' | 'mehrereFahrzeuge'
  @ApiProperty({ ...CAR_CENTS, nullable: true, description: 'The car’s own costs with its AfA (R 8.1 Abs. 9 Nr. 2 LStR).' }) totalCostsEur!: Cents | null
  @ApiProperty({ ...CAR_CENTS, nullable: true, description: 'The AfA of the one Personenwagen; null without one (a leased car).' }) depreciationEur!: Cents | null
  @ApiProperty({ ...CAR_CENTS, nullable: true }) leasingEur!: Cents | null
  @ApiProperty({ ...CAR_CENTS, nullable: true, description: 'The costs with input VAT (§ 3 Abs. 9a Nr. 1 UStG).' }) costsWithInputVatEur!: Cents | null
  @ApiProperty({ type: String, nullable: true, description: 'Acquisition date of the one Personenwagen in the register.' }) acquired!: string | null
}


// ---------------------------------------------------------------------------------------------------
// Firmenwagen (ADR-0101 §22)

export class CarCommuteResultDto {
  @ApiProperty(CAR_CENTS) valueEur!: Cents
  @ApiProperty(CAR_CENTS) allowanceEur!: Cents
  @ApiProperty(CAR_CENTS) nonDeductibleEur!: Cents
}

export class CarVatResultDto {
  @ApiProperty({ ...CAR_CENTS, description: 'Net base of the Wertabgabe at 19 %.' }) baseEur!: Cents
  @ApiProperty(CAR_CENTS) vatEur!: Cents
  @ApiProperty({ ...CAR_CENTS, description: 'The part without VAT (20 % of the 1 % value).' }) freeOfVatEur!: Cents
}

export class CompanyCarResultDto {
  @ApiProperty({ enum: ['berechnet', 'nicht_zulaessig', 'offen'] }) kind!: 'berechnet' | 'nicht_zulaessig' | 'offen'
  @ApiPropertyOptional({ enum: ['pauschal', 'fahrtenbuch'] }) method?: 'pauschal' | 'fahrtenbuch' | undefined
  @ApiPropertyOptional({ type: Number, description: 'Fraction of the list price (1, 0,5, 0,25).' }) factor?: number | undefined
  @ApiPropertyOptional(CAR_CENTS) assessedListPriceEur?: Cents | undefined
  @ApiPropertyOptional({ ...CAR_CENTS, description: 'The Entnahme of the year.' }) privateUseEur?: Cents | undefined
  @ApiPropertyOptional({ type: CarCommuteResultDto, nullable: true }) commute?: CarCommuteResultDto | null | undefined
  @ApiPropertyOptional({ type: Boolean }) capped?: boolean | undefined
  @ApiPropertyOptional({ type: CarVatResultDto, nullable: true }) vat?: CarVatResultDto | null | undefined
  @ApiPropertyOptional({ enum: ['betriebliche_nutzung_bis_50'] }) reason?: 'betriebliche_nutzung_bis_50' | undefined
  @ApiPropertyOptional({ type: [String] }) missing?: readonly string[] | undefined
}

// ---------------------------------------------------------------------------------------------------
// Umsatzsteuer-Voranmeldung und Zusammenfassende Meldung (ADR-0101 §22)

export class VatPeriodFactsDto {
  @ApiPropertyOptional({ enum: ['monat', 'quartal', 'befreit'], nullable: true, description: 'The period the office set; absent = derived from the year before.' }) @IsOptional() @IsIn(['monat', 'quartal', 'befreit']) period?: 'monat' | 'quartal' | 'befreit' | null | undefined
  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'Dauerfristverlängerung (§ 46 UStDV).' }) @IsOptional() @IsBoolean() extension?: boolean | null | undefined
  @ApiPropertyOptional({ ...AMOUNT, nullable: true, description: 'The Sondervorauszahlung as paid; absent = 1/11 of last year (§ 47 UStDV).' }) @IsOptional() @IsInt() @Min(0) specialPrepaymentEur?: Cents | null | undefined
  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'Monthly by choice after a refund above the limit (§ 18 Abs. 2a UStG).' }) @IsOptional() @IsBoolean() chooseMonthly?: boolean | null | undefined
  @ApiPropertyOptional({ type: Boolean, nullable: true, description: 'Freed from keeping books by the office (§ 148 AO): Istversteuerung whatever the turnover (§ 20 Satz 1 Nr. 2 UStG).' }) @IsOptional() @IsBoolean() exemptFromBookkeeping?: boolean | null | undefined
}

export class VatPeriodDto {
  @ApiProperty({ type: String, example: 'Q1/2025' }) label!: string
  @ApiProperty({ type: String }) from!: string
  @ApiProperty({ type: String }) to!: string
  @ApiProperty({ type: String, description: 'Due date before any § 108 AO shift.' }) due!: string
  @ApiProperty({ ...moneyUnit('centMap'), type: 'object', additionalProperties: { type: 'integer' }, description: 'Kennzahl → euros (USt 1 A).' }) kennzahlen!: Record<string, Cents>
  @ApiProperty({ ...AMOUNT, description: 'Kz 83: to pay (+) or refund (−).' }) vatDueEur!: Cents
}

export class EcSalesRowDto {
  @ApiProperty({ type: String, nullable: true, description: 'The buyer’s VAT id; null when the entry has none (to be completed).' }) vatId!: string | null
  @ApiProperty(AMOUNT) goodsEur!: Cents
  @ApiProperty(AMOUNT) servicesEur!: Cents
}

export class EcSalesReportDto {
  @ApiProperty({ type: String }) label!: string
  @ApiProperty({ type: String }) due!: string
  @ApiProperty({ type: [EcSalesRowDto] }) rows!: readonly EcSalesRowDto[]
}

export class EcSalesListDto {
  @ApiProperty({ enum: ['monat', 'quartal'] }) period!: 'monat' | 'quartal'
  @ApiProperty({ type: [EcSalesReportDto] }) reports!: readonly EcSalesReportDto[]
}

export class VatPrepaymentsDto implements VatPrepaymentOverview {
  @ApiProperty({ enum: ['monat', 'quartal', 'befreit'] }) period!: 'monat' | 'quartal' | 'befreit'
  @ApiProperty({ enum: ['angabe', 'vorjahressteuer', 'gruendung_schaetzung', 'wahl_ueberschuss'] }) periodSource!: 'angabe' | 'vorjahressteuer' | 'gruendung_schaetzung' | 'wahl_ueberschuss'
  @ApiProperty({ type: Boolean }) extension!: boolean
  @ApiProperty({ ...moneyCount('cent'), nullable: true, description: 'Sondervorauszahlung, euros; monthly filers with extension only.' }) specialPrepaymentEur!: Cents | null
  @ApiProperty({ type: [VatPeriodDto] }) periods!: readonly VatPeriodDto[]
  @ApiProperty({ ...AMOUNT, description: 'All prepayments with the Sondervorauszahlung: the annual return’s Vorauszahlungssoll.' }) totalEur!: Cents
  @ApiProperty({ type: EcSalesListDto }) ecSalesList!: EcSalesListDto
}

// ---------------------------------------------------------------------------------------------------
// § 16 / § 34 and § 34a (ADR-0101 §22)

export class DisposalFactsDto {
  @ApiProperty({ enum: ['veraeusserung', 'aufgabe'] }) @IsIn(['veraeusserung', 'aufgabe']) kind!: 'veraeusserung' | 'aufgabe'
  @ApiProperty({ type: String, example: '2025-09-30' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string
  @ApiProperty({ ...AMOUNT, description: 'Price, or for an Aufgabe the value of the assets taken over and the proceeds of their sale.' }) @IsInt() @Min(0) priceEur!: Cents
  @ApiProperty(AMOUNT) @IsInt() @Min(0) costsEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Wert des Betriebsvermögens (capital account) at the date.' }) @IsInt() capitalAccountEur!: Cents
  @ApiProperty({ type: Boolean, description: '§ 16 Abs. 4: allowance applied for (age 55 or disabled, never used before).' }) @IsBoolean() allowance!: boolean
  @ApiProperty({ enum: ['fuenftel', 'ermaessigt', 'keine'] }) @IsIn(['fuenftel', 'ermaessigt', 'keine']) method!: 'fuenftel' | 'ermaessigt' | 'keine'
}

export class RetainedFactsDto {
  @ApiProperty({ ...AMOUNT, description: 'The amount applied for under § 34a.' }) @IsInt() @Min(0) requestedEur!: Cents
  @ApiPropertyOptional({ ...AMOUNT, description: 'Nachversteuerungspflichtiger Betrag of the last Feststellung.' }) @IsOptional() @IsInt() @Min(0) carriedForwardEur?: Cents | undefined
  @ApiPropertyOptional({ ...AMOUNT, description: 'From 2024: withdrawals this year to pay the § 34a tax of earlier years (Abs. 2 Satz 2); this year\'s tax the app deems paid from the withdrawals itself (Satz 3).' }) @IsOptional() @IsInt() @Min(0) withdrawalsForRetainedTaxEur?: Cents | undefined
}

export class DisposalResultDto {
  @ApiProperty(AMOUNT) gainEur!: Cents
  @ApiProperty(AMOUNT) allowanceEur!: Cents
  @ApiProperty(AMOUNT) taxableGainEur!: Cents
  @ApiProperty({ enum: ['fuenftel', 'ermaessigt', 'keine'] }) method!: 'fuenftel' | 'ermaessigt' | 'keine'
}

export class RetainedResultDto {
  @ApiProperty(AMOUNT) nonWithdrawnEur!: Cents
  @ApiProperty(AMOUNT) favouredEur!: Cents
  @ApiProperty({ type: Number }) rate!: number
  @ApiProperty(AMOUNT) taxEur!: Cents
  @ApiProperty(AMOUNT) recaptureBaseEur!: Cents
  @ApiProperty(AMOUNT) recaptureEur!: Cents
  @ApiProperty({ ...AMOUNT, description: 'Nachversteuerungspflichtiger Betrag to be declared at year end.' }) nextCarriedForwardEur!: Cents
}

export class SpecialTariffsDto {
  @ApiProperty({ type: DisposalResultDto, nullable: true }) disposal!: DisposalResultDto | null
  @ApiProperty({ type: RetainedResultDto, nullable: true, description: '§ 34a: the result; null without facts or for an EÜR.' }) retained!: RetainedResultDto | null
  @ApiProperty({ type: Boolean, description: '§ 34a was asked for but the profit is an EÜR: only a Bilanzierer may (§ 4 Abs. 1, § 5 EStG).' }) retainedOnlyBilanz!: boolean
}

// ---------------------------------------------------------------------------------------------------
// Lohn (ADR-0101 §22)

const PAYROLL_CENTS = { ...moneyCount('cent'), description: 'Euros.' } as const

export class PayrollRunInputDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: 12 }) @IsInt() @Min(1) @Max(12) month!: number
  @ApiProperty({ enum: ['regulaer', 'minijob'] }) @IsIn(['regulaer', 'minijob']) kind!: 'regulaer' | 'minijob'
  @ApiProperty({ type: String, maxLength: 80, description: 'The employee as the user calls them.' }) @IsString() @MaxLength(80) employee!: string
  @ApiProperty(PAYROLL_CENTS) @IsInt() @Min(0) grossEur!: Cents
  @ApiPropertyOptional(PAYROLL_CENTS) @IsOptional() @IsInt() @Min(0) wageTaxEur?: Cents | undefined
  @ApiPropertyOptional(PAYROLL_CENTS) @IsOptional() @IsInt() @Min(0) soliEur?: Cents | undefined
  @ApiPropertyOptional(PAYROLL_CENTS) @IsOptional() @IsInt() @Min(0) churchTaxEur?: Cents | undefined
  @ApiPropertyOptional({ enum: [...CHURCH_CODES], nullable: true, description: 'Church-tax code of the ELStAM; ev and rk go to Kz 61/62, the others to the line of the Betriebsstätte’s Land.' })
  @IsOptional()
  @IsIn([...CHURCH_CODES, null])
  church?: ChurchCode | null | undefined
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'Pauschale Lohnsteuer the employer takes over (§§ 40, 40a Abs. 1, 3, 40b EStG), Kz 41.' }) @IsOptional() @IsInt() @Min(0) flatWageTaxEur?: Cents | undefined
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'Pauschale Lohnsteuer under § 37b EStG, Kz 44.' }) @IsOptional() @IsInt() @Min(0) flat37bTaxEur?: Cents | undefined
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'Pauschale Kirchensteuer in the simplified procedure, Kz 47.' }) @IsOptional() @IsInt() @Min(0) flatChurchTaxEur?: Cents | undefined
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'BAV-Förderbetrag taken off the wage tax (§ 100 EStG), Kz 45; at most 288 € a year per employee.' }) @IsOptional() @IsInt() @Min(0) @Max(28_800) bavSupportEur?: Cents | undefined
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'The employee’s share of social security.' }) @IsOptional() @IsInt() @Min(0) employeeSocialEur?: Cents | undefined
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'The employer’s share and the levies.' }) @IsOptional() @IsInt() @Min(0) employerSocialEur?: Cents | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Minijob: in the statutory health insurance (flat 13 % KV).' }) @IsOptional() @IsBoolean() statutoryHealthInsured?: boolean | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Minijob: exempt from the pension insurance.' }) @IsOptional() @IsBoolean() rvExempt?: boolean | undefined
  @ApiPropertyOptional({ type: Boolean, description: 'Minijob: false for an employer with more than 30 employees, who pays no U1 (§ 1 Abs. 1 AAG).' }) @IsOptional() @IsBoolean() u1Applies?: boolean | undefined
}

export class PayrollRunDto {
  @ApiProperty({ type: String }) id!: string
  @ApiProperty({ type: Number }) month!: number
  @ApiProperty({ enum: ['regulaer', 'minijob'] }) kind!: 'regulaer' | 'minijob'
  @ApiProperty({ type: String }) employee!: string
  @ApiProperty(PAYROLL_CENTS) grossEur!: Cents
  @ApiProperty(PAYROLL_CENTS) netEur!: Cents
  @ApiPropertyOptional({ ...PAYROLL_CENTS, description: 'Pension contribution above gross pay, owed by the employee.' })
  reimbursementEur?: Cents
  @ApiProperty(PAYROLL_CENTS) wageTaxEur!: Cents
  @ApiProperty(PAYROLL_CENTS) employerChargesEur!: Cents
  @ApiProperty({ type: Number, nullable: true }) entryNumber!: number | null
}

export class WageTaxReturnDto {
  @ApiProperty({ type: String }) label!: string
  @ApiProperty({ type: String }) due!: string
  @ApiProperty({ ...moneyUnit('payrollMap'), type: 'object', additionalProperties: { type: 'integer' }, description: 'Kennzahl → value (Lohnsteuer-Anmeldung).' }) kennzahlen!: Record<string, number>
}

export class MinijobMonthDto {
  @ApiProperty({ type: Number }) month!: number
  @ApiProperty({ ...PAYROLL_CENTS, description: 'Employer charges and the Minijobber’s RV share, to the Minijob-Zentrale.' }) totalEur!: Cents
}

export class PayrollOverviewDto implements PayrollOverview {
  @ApiProperty({ type: [PayrollRunDto] }) runs!: readonly PayrollRunDto[]
  @ApiProperty({ enum: ['monat', 'quartal', 'jahr'] }) wageTaxPeriod!: 'monat' | 'quartal' | 'jahr'
  @ApiProperty({ type: [WageTaxReturnDto] }) wageTaxReturns!: readonly WageTaxReturnDto[]
  @ApiProperty({ type: [MinijobMonthDto] }) minijobCharges!: readonly MinijobMonthDto[]
  @ApiProperty({ type: [String], description: 'Church-tax codes the Anmeldung of the Betriebsstätte’s Land has no line for: their tax is in Kz 83 only.' }) unassignedChurchCodes!: readonly string[]
}
