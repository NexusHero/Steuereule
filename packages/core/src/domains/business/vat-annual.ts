import { asCents, ceilToUnit, floorToUnit, WHOLE_EURO, centsFromEuro, euroFromCents, scaleCents, FULL_PERCENT, type Cents } from '../../common/cents'
import { CASH_ACCOUNTING_LIMIT_STEPS, isVatAnnualReturnYear, valueForYear } from '../../math/tax-parameters'
/**
 * Umsatzsteuer-Jahreserklärung (§ 18 Abs. 3 UStG) for a business under the general rules, and the
 * § 13b tax a Kleinunternehmer still owes as recipient. The Voranmeldungen stay outside the app; the
 * user enters what he prepaid as one sum (ADR-0101 decision 8). Whether the small business rule
 * applies is `checkSmallBusiness` in `domains/business-taxes.ts`.
 */

/**
 * § 12 Abs. 1 and 2 UStG: 19 % and 7 % throughout 2022–2026; § 12 Abs. 3 UStG: 0 % for photovoltaic
 * systems up to 30 kWp from 2023 (Jahressteuergesetz 2022).
 */
export const VAT_PERCENT = { standard: 19, reduced: 7, zero: 0 } as const
export const VAT_RATES = { standard: VAT_PERCENT.standard / FULL_PERCENT, reduced: VAT_PERCENT.reduced / FULL_PERCENT, zero: 0 } as const

export type VatRateKind = keyof typeof VAT_RATES

/**
 * Restaurant and catering services, drinks excluded (§ 12 Abs. 2 Nr. 15 UStG): 7 % from 1.7.2020 to
 * 31.12.2023 (Corona-Steuerhilfegesetz, extended twice), 19 % in 2024 and 2025, 7 % again and without
 * end date from 1.1.2026 (Steueränderungsgesetz 2025 of 22.12.2025, BGBl. 2025 I Nr. 363).
 */
export function restaurantFoodRate(serviceDate: string): VatRateKind {
  if (serviceDate >= '2020-07-01' && serviceDate <= '2023-12-31') return 'reduced'
  return serviceDate >= '2026-01-01' ? 'reduced' : 'standard'
}

/**
 * Gas and district heating (§ 28 Abs. 5 UStG): 7 % from 1.10.2022 to 31.3.2024 (Gesetz zur temporären
 * Senkung des Umsatzsteuersatzes auf Gaslieferungen über das Erdgasnetz of 19.10.2022).
 */
export function gasSupplyRate(supplyDate: string): VatRateKind {
  return supplyDate >= '2022-10-01' && supplyDate <= '2024-03-31' ? 'reduced' : 'standard'
}

export type VatMethod = 'soll' | 'ist'

/**
 * § 20 Satz 1 UStG: Istversteuerung on application up to a Gesamtumsatz of the year before of
 * 800.000 € from 2024 (Wachstumschancengesetz), 600.000 € before (Nr. 1); for a business freed from keeping books
 * under § 148 AO (Nr. 2); for a freelance activity regardless of turnover (Nr. 3). Nr. 4 is for public bodies,
 * never a person using the app. Returns whether the office may grant it.
 */
export function cashAccountingAllowed(year: number, priorYearTotalTurnoverEur: number, freelance: boolean, exemptFromBookkeeping = false): boolean {
  return cashAccountingAllowedCents(year, centsFromEuro(priorYearTotalTurnoverEur), freelance, exemptFromBookkeeping)
}

/** Compare turnover in cents with the annual threshold of § 20 Satz 1 UStG. */
export function cashAccountingAllowedCents(year: number, turnover: Cents, freelance: boolean, exemptFromBookkeeping = false): boolean {
  if (freelance || exemptFromBookkeeping) return true
  return turnover <= centsFromEuro(valueForYear(CASH_ACCOUNTING_LIMIT_STEPS, year))
}

export type NetByRate<M extends number = number> = Partial<Record<VatRateKind, M>>

export interface VatAnnualInput<M extends number = number> {
  readonly year: number
  /** Soll: by agreed fees; Ist: by fees received (§ 13 Abs. 1 Nr. 1 a and b UStG). The amounts below follow it. */
  readonly method: VatMethod
  /** 'klein': § 19 UStG applies; only § 13b tax is owed and nothing is deducted (§ 19 Abs. 1 Satz 4 UStG until 2024, § 15 Abs. 2 Satz 1 Nr. 1 UStG from 2025). */
  readonly regime: 'regel' | 'klein'
  /** Taxable net turnover by rate, including unentgeltliche Wertabgaben (§ 3 Abs. 1b, 9a UStG). */
  readonly taxableNetEur: NetByRate<M>
  /** Tax free with input tax deduction: exports and intra-EU supplies (§ 4 Nr. 1 UStG). */
  readonly taxFreeWithDeductionEur?: M | undefined
  /** Tax free without deduction: § 4 Nr. 8–29 UStG (doctors, insurance, letting …). */
  readonly taxFreeWithoutDeductionEur?: M | undefined
  /** § 13b UStG: net fees for services received where the user owes the tax as recipient. */
  readonly reverseChargeNetEur?: NetByRate<M> | undefined
  /** Input tax from invoices (§ 15 Abs. 1 Satz 1 Nr. 1 UStG), already reduced for private use. */
  readonly inputVatEur: M
  /** The prepayments of the year as the user paid them (sum of the Voranmeldungen and Sondervorauszahlung). */
  readonly prepaymentsEur: M
  /** The Vorsteuerberichtigung of the year (§ 15a UStG): positive more input tax, negative to pay back. */
  readonly inputVatCorrectionEur?: M | undefined
}

export interface VatAnnualResult<M extends number = number> {
  readonly outputVat: Readonly<Record<VatRateKind, M>>
  readonly reverseChargeVatEur: M
  readonly inputVatDeductibleEur: M
  /** The § 15a correction inside `vatOfYearEur`. */
  readonly inputVatCorrectionEur: M
  /** Umsatzsteuer of the year (verbleibende Umsatzsteuer before the prepayments). */
  readonly vatOfYearEur: M
  readonly prepaymentsEur: M
  /** Positive = Nachzahlung (Abschlusszahlung), negative = Erstattung. */
  readonly balanceEur: M
}


/** @pure-helper Translate the legacy net amounts into integer counts by rate. */
export function vatNetInCents(net: NetByRate): NetByRate<Cents> {
  return { standard: centsFromEuro(net.standard ?? 0), reduced: centsFromEuro(net.reduced ?? 0), zero: centsFromEuro(net.zero ?? 0) }
}

/** § 18 UStG, USt 2 E: drop cents from each net base towards zero, including refunds. */
export function vatBaseCents(value: Cents | undefined): Cents {
  const net = value ?? asCents(0)
  return net < 0 ? ceilToUnit(net, WHOLE_EURO) : floorToUnit(net, WHOLE_EURO)
}

/** Apply each rate to its own taxable base (§ 12 Abs. 1–3 UStG). */
export function vatByRateCents(net: NetByRate<Cents> | undefined): Record<VatRateKind, Cents> {
  return {
    standard: scaleCents(vatBaseCents(net?.standard), VAT_PERCENT.standard, FULL_PERCENT),
    reduced: scaleCents(vatBaseCents(net?.reduced), VAT_PERCENT.reduced, FULL_PERCENT),
    zero: asCents(0),
  }
}

/**
 * The annual return: output tax by rate on the net turnover, plus the § 13b tax as recipient, less
 * the input tax. The § 13b tax is deductible again as input tax (§ 15 Abs. 1 Satz 1 Nr. 4 UStG) when
 * the business may deduct at all; a Kleinunternehmer may not (§ 19 Abs. 1 Satz 4 UStG until 2024, § 15 Abs. 2 Satz 1 Nr. 1 UStG from 2025).
 * Turnover without deduction does not cut input tax here: the caller enters only deductible input
 * tax (§ 15 Abs. 2 and 4 UStG need the split per invoice, which the bookkeeping holds).
 */
export function vatAnnualReturn(input: VatAnnualInput): VatAnnualResult {
  const result = vatAnnualReturnCents({
    year: input.year, regime: input.regime, method: input.method,
    taxableNetEur: vatNetInCents(input.taxableNetEur), reverseChargeNetEur: vatNetInCents(input.reverseChargeNetEur ?? {}),
    inputVatEur: centsFromEuro(input.inputVatEur), prepaymentsEur: centsFromEuro(input.prepaymentsEur),
    inputVatCorrectionEur: centsFromEuro(input.inputVatCorrectionEur ?? 0),
  })
  return {
    outputVat: { standard: euroFromCents(result.outputVat.standard), reduced: euroFromCents(result.outputVat.reduced), zero: 0 },
    reverseChargeVatEur: euroFromCents(result.reverseChargeVatEur), inputVatDeductibleEur: euroFromCents(result.inputVatDeductibleEur),
    inputVatCorrectionEur: euroFromCents(result.inputVatCorrectionEur), vatOfYearEur: euroFromCents(result.vatOfYearEur),
    prepaymentsEur: euroFromCents(result.prepaymentsEur), balanceEur: euroFromCents(result.balanceEur),
  }
}

/** Annual balance with input VAT, corrections and prepayments (§ 18 Abs. 3, §§ 13b, 15, 15a UStG). */
export function vatAnnualReturnCents(input: VatAnnualInput<Cents>): VatAnnualResult<Cents> {
  if (!isVatAnnualReturnYear(input.year)) throw new RangeError('the VAT return covers 2022–2026')
  const small = input.regime === 'klein'
  const outputVat = vatByRateCents(small ? undefined : input.taxableNetEur)
  const reverse = vatByRateCents(input.reverseChargeNetEur)
  const reverseChargeVatEur = asCents(reverse.standard + reverse.reduced)
  const inputVatDeductibleEur = small ? asCents(0) : asCents(input.inputVatEur + reverseChargeVatEur)
  // § 15a also binds a Kleinunternehmer: a move to or from § 19 is a change of the deductible share.
  const inputVatCorrectionEur = asCents(input.inputVatCorrectionEur ?? 0)
  const vatOfYearEur = asCents(outputVat.standard + outputVat.reduced + reverseChargeVatEur - inputVatDeductibleEur - inputVatCorrectionEur)
  return {
    outputVat,
    reverseChargeVatEur,
    inputVatDeductibleEur,
    inputVatCorrectionEur,
    vatOfYearEur,
    prepaymentsEur: input.prepaymentsEur,
    balanceEur: asCents(vatOfYearEur - input.prepaymentsEur),
  }
}
