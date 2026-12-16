import { asCents, centsFromEuro, euroFromCents, FULL_PERCENT, scaleCents, WHOLE_EURO, type Cents } from '../../common/cents'
import { type VatRateKind, VAT_PERCENT, vatNetInCents, vatBaseCents as whole } from './vat-annual'
import { VAT_PERIOD_LIMIT_STEPS, appliesFrom, valueForYear } from '../../math/tax-parameters'

/**
 * The Umsatzsteuer-Voranmeldung (§ 18 Abs. 1, 2, 2a UStG, §§ 46–48 UStDV) and the Zusammenfassende
 * Meldung (§ 18a UStG), ADR-0101 §22. The app computes and shows the Kennzahlen to type into Mein ELSTER;
 * it does not transmit. Sources: docs/research/self-employed-extension.html §3, §4.
 */

export type VatFilingPeriod = 'monat' | 'quartal' | 'befreit'

/** § 18 Abs. 2 Satz 2, 3 and Abs. 2a: 7.500 € / 1.000 € until 2024, 9.000 € / 2.000 € from 2025. */
export function vatPeriodLimits(year: number): { readonly monthlyAboveEur: number; readonly exemptUpToEur: number } {
  return valueForYear(VAT_PERIOD_LIMIT_STEPS, year)
}

export interface FilingPeriodInput<M extends number = number> {
  readonly year: number
  /** The VAT of the year before (Abschlusszahlung basis): positive owed, negative a refund. */
  readonly priorYearVatEur?: M | undefined
  /** Months the business was active in the year before, when it started then; the VAT is annualised. */
  readonly priorYearMonthsActive?: number | undefined
  /** The business starts this year: the expected VAT of the running year decides (Satz 6, 2021–2026). */
  readonly founding?: { readonly expectedVatEur: M } | undefined
  /** Abs. 2a: with a refund above the limit the business may choose the month. */
  readonly chooseMonthly?: boolean | undefined
}

/**
 * The period of the Voranmeldung. Satz 4 (founders monthly in their first two years) is suspended for
 * 2021–2026 (Satz 6): a founder takes the expected VAT of the year, a part year before is annualised.
 * § 18 Abs. 2 and 2a UStG.
 */
export function vatFilingPeriod(input: FilingPeriodInput): { readonly period: VatFilingPeriod; readonly reason: 'vorjahressteuer' | 'gruendung_schaetzung' | 'wahl_ueberschuss' } {
  return vatFilingPeriodCents({
    ...input, priorYearVatEur: centsFromEuro(input.priorYearVatEur ?? 0),
    founding: input.founding && { expectedVatEur: centsFromEuro(input.founding.expectedVatEur) },
  })
}

/** Choose a filing period from the previous liability or founding estimate (§ 18 Abs. 2 and 2a UStG). */
export function vatFilingPeriodCents(input: FilingPeriodInput<Cents>): ReturnType<typeof vatFilingPeriod> {
  const values = vatPeriodLimits(input.year)
  const limits = { monthlyAboveEur: centsFromEuro(values.monthlyAboveEur), exemptUpToEur: centsFromEuro(values.exemptUpToEur) }
  if (input.founding) {
    const vat = input.founding.expectedVatEur
    // Satz 3 frees only a small tax owed, not an expected refund.
    return { period: vat > limits.monthlyAboveEur ? 'monat' : vat <= limits.exemptUpToEur && vat >= 0 ? 'befreit' : 'quartal', reason: 'gruendung_schaetzung' }
  }
  const months = Math.min(12, Math.max(1, Math.ceil(input.priorYearMonthsActive ?? 12)))
  const vat = scaleCents(asCents(input.priorYearVatEur ?? 0), 12, months)
  if (vat < -limits.monthlyAboveEur && input.chooseMonthly) return { period: 'monat', reason: 'wahl_ueberschuss' }
  if (vat > limits.monthlyAboveEur) return { period: 'monat', reason: 'vorjahressteuer' }
  if (vat <= limits.exemptUpToEur && vat >= 0) return { period: 'befreit', reason: 'vorjahressteuer' }
  return { period: 'quartal', reason: 'vorjahressteuer' }
}

export interface VatPeriod {
  readonly label: string
  readonly from: string
  readonly to: string
  /** The 10th after the period, a month later with the Dauerfristverlängerung (§ 46 UStDV); before § 108 AO shifts. */
  readonly due: string
}

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()

function dueAfter(year: number, month: number, extension: boolean): string {
  const m = month + (extension ? 2 : 1)
  const y = year + Math.floor((m - 1) / 12)
  return `${y}-${pad(((m - 1) % 12) + 1)}-10`
}

export function vatPeriodsOf(year: number, period: VatFilingPeriod, extension: boolean): readonly VatPeriod[] {
  if (period === 'befreit') return []
  const step = period === 'monat' ? 1 : 3
  const out: VatPeriod[] = []
  for (let start = 1; start <= 12; start += step) {
    const end = start + step - 1
    out.push({
      label: period === 'monat' ? `${pad(start)}/${year}` : `Q${(start + 2) / 3}/${year}`,
      from: `${year}-${pad(start)}-01`,
      to: `${year}-${pad(end)}-${pad(lastDay(year, end))}`,
      due: dueAfter(year, end, extension),
    })
  }
  return out
}

/**
 * § 47 UStDV: 1/11 of the prepayments of the year before (without the Sondervorauszahlung's deduction),
 * a part year annualised with begun months counted as full (Abs. 2). Only for monthly filers.
 */
export function specialPrepayment(input: { readonly priorYearPrepaymentsEur: number; readonly priorYearMonthsActive?: number | undefined }): number {
  return euroFromCents(specialPrepaymentCents({ ...input, priorYearPrepaymentsEur: centsFromEuro(input.priorYearPrepaymentsEur) }))
}

/** Apply the monthly annualisation and the eleventh in one division (§ 47 UStDV). */
export function specialPrepaymentCents(input: { readonly priorYearPrepaymentsEur: Cents; readonly priorYearMonthsActive?: number | undefined }): Cents {
  const months = Math.min(12, Math.max(1, Math.ceil(input.priorYearMonthsActive ?? 12)))
  return scaleCents(asCents(Math.max(0, input.priorYearPrepaymentsEur)), 12, months * 11, WHOLE_EURO)
}

export interface PeriodFigures<M extends number = number> {
  readonly taxableNetEur: Partial<Record<VatRateKind, M>>
  readonly intraEuAcquisitionNetEur: Partial<Record<VatRateKind, M>>
  /** § 13b Abs. 1 UStG: services of EU businesses. */
  readonly reverseChargeEuServicesNetEur: M
  /** § 13b Abs. 2 Nr. 1, 2, 4–12: the other cases (construction, foreign non-EU services …). */
  readonly reverseChargeOtherNetEur: M
  /** The part of the two § 13b bases above that is taxed at 7 % (§ 13b Abs. 1 and 2 cover reduced-rate supplies too). */
  readonly reverseChargeEuServicesReducedNetEur?: M | undefined
  readonly reverseChargeOtherReducedNetEur?: M | undefined
  /** Intra-EU supplies to a buyer with a VAT id (Kz 41). */
  readonly taxFreeWithDeductionEur: M
  /** § 4 Nr. 8–29 UStG (Kz 48). */
  readonly taxFreeWithoutDeductionEur: M
  /** B2B services taxable in another member state (§ 18b Satz 1 Nr. 2, Kz 21). */
  readonly euServicesNetEur: M
  /** Input VAT from invoices (Kz 66). */
  readonly inputVatEur: M
}

export interface VatPeriodResult<M extends number = number> {
  /** Kennzahl → amount, only where there is one. */
  readonly kennzahlen: Readonly<Record<string, M>>
  /** Kz 83: positive to pay, negative a refund. */
  readonly vatDueEur: M
}

const standard = (base: number) => scaleCents(asCents(base), VAT_PERCENT.standard, FULL_PERCENT)
const reducedRate = (base: number) => scaleCents(asCents(base), VAT_PERCENT.reduced, FULL_PERCENT)

/**
 * The Kennzahlen of USt 1 A 2026 (Kz 81/86 taxable, 41 ig. Lieferungen, 21, 48, 89/93 ig. Erwerb,
 * 46/47 and 84/85 § 13b, 66/61/67 input VAT, 39 Sondervorauszahlung, 83). That 2022–2025 used the same
 * Kennzahlen could not be checked against the old forms (research §3); the help says so.
 */
export function vatPeriodReturn(input: { readonly figures: PeriodFigures; readonly regime: 'regel' | 'klein'; readonly specialPrepaymentDeductionEur?: number | undefined; readonly year?: number | undefined }): VatPeriodResult {
  const f = input.figures
  const result = vatPeriodReturnCents({
    ...input,
    specialPrepaymentDeductionEur: centsFromEuro(input.specialPrepaymentDeductionEur ?? 0),
    figures: {
      taxableNetEur: vatNetInCents(f.taxableNetEur), intraEuAcquisitionNetEur: vatNetInCents(f.intraEuAcquisitionNetEur),
      reverseChargeEuServicesNetEur: centsFromEuro(f.reverseChargeEuServicesNetEur),
      reverseChargeOtherNetEur: centsFromEuro(f.reverseChargeOtherNetEur),
      reverseChargeEuServicesReducedNetEur: centsFromEuro(f.reverseChargeEuServicesReducedNetEur ?? 0),
      reverseChargeOtherReducedNetEur: centsFromEuro(f.reverseChargeOtherReducedNetEur ?? 0),
      taxFreeWithDeductionEur: centsFromEuro(f.taxFreeWithDeductionEur), taxFreeWithoutDeductionEur: centsFromEuro(f.taxFreeWithoutDeductionEur),
      euServicesNetEur: centsFromEuro(f.euServicesNetEur), inputVatEur: centsFromEuro(f.inputVatEur),
    },
  })
  return { kennzahlen: Object.fromEntries(Object.entries(result.kennzahlen).map(([k, v]) => [k, euroFromCents(v)])), vatDueEur: euroFromCents(result.vatDueEur) }
}

/** § 18 Abs. 1, 3 UStG: both declarations use whole euros per category and rate.
 * Keep raw ledger totals outside this projection for turnover tests and reconciliations.
 */
export function declaredVatFigures(raw: PeriodFigures<Cents>) {
  const split = (total: Cents, low = asCents(0)) => {
    const regular = whole(asCents(total - low))
    const reduced = whole(low)
    return { standard: regular, reduced, total: asCents(regular + reduced) }
  }
  const eu = split(raw.reverseChargeEuServicesNetEur, raw.reverseChargeEuServicesReducedNetEur)
  const other = split(raw.reverseChargeOtherNetEur, raw.reverseChargeOtherReducedNetEur)
  const acquisition = { standard: whole(raw.intraEuAcquisitionNetEur.standard), reduced: whole(raw.intraEuAcquisitionNetEur.reduced) }
  return {
    taxableNetEur: { standard: whole(raw.taxableNetEur.standard), reduced: whole(raw.taxableNetEur.reduced), zero: whole(raw.taxableNetEur.zero) },
    intraEuAcquisitionNetEur: acquisition,
    reverseChargeEuServicesNetEur: eu.total,
    reverseChargeOtherNetEur: other.total,
    reverseChargeEuServicesReducedNetEur: eu.reduced,
    reverseChargeOtherReducedNetEur: other.reduced,
    reverseChargeNetEur: {
      standard: asCents(acquisition.standard + eu.standard + other.standard),
      reduced: asCents(acquisition.reduced + eu.reduced + other.reduced),
    },
    taxFreeWithDeductionEur: whole(raw.taxFreeWithDeductionEur),
    taxFreeWithoutDeductionEur: whole(raw.taxFreeWithoutDeductionEur),
    euServicesNetEur: whole(raw.euServicesNetEur),
    inputVatEur: raw.inputVatEur,
  }
}

/** Calculate the advance return from whole-euro bases and cent deductions (§ 18 Abs. 1, §§ 12, 13b, 15 UStG). */
export function vatPeriodReturnCents(input: { readonly figures: PeriodFigures<Cents>; readonly regime: 'regel' | 'klein'; readonly specialPrepaymentDeductionEur?: Cents | undefined; readonly year?: number | undefined }): VatPeriodResult<Cents> {
  const f = declaredVatFigures(input.figures)
  const k: Record<string, Cents> = {}
  const put = (kz: string, value: number) => {
    if (value !== 0) k[kz] = asCents(value)
  }
  const small = input.regime === 'klein'
  const out19 = small ? 0 : standard(f.taxableNetEur.standard ?? 0)
  const out7 = small ? 0 : reducedRate(f.taxableNetEur.reduced ?? 0)
  const ig19 = standard(f.intraEuAcquisitionNetEur.standard ?? 0)
  const ig7 = reducedRate(f.intraEuAcquisitionNetEur.reduced ?? 0)
  const rcTax = (base: number, reduced: number) => standard(base - reduced) + reducedRate(reduced)
  const rcEu = rcTax(f.reverseChargeEuServicesNetEur, f.reverseChargeEuServicesReducedNetEur ?? 0)
  const rcOther = rcTax(f.reverseChargeOtherNetEur, f.reverseChargeOtherReducedNetEur ?? 0)
  if (!small) {
    put('81', f.taxableNetEur.standard ?? 0)
    put('86', f.taxableNetEur.reduced ?? 0)
    // 0 % for photovoltaic supplies (§ 12 Abs. 3 UStG): Kz 87 from the 2023 form on (verified).
    if (appliesFrom('vatZeroRatePhotovoltaic', input.year ?? 2026)) put('87', f.taxableNetEur.zero ?? 0)
    put('41', f.taxFreeWithDeductionEur)
    put('48', f.taxFreeWithoutDeductionEur)
    put('21', f.euServicesNetEur)
  }
  put('89', f.intraEuAcquisitionNetEur.standard ?? 0)
  put('93', f.intraEuAcquisitionNetEur.reduced ?? 0)
  put('46', f.reverseChargeEuServicesNetEur)
  put('47', rcEu)
  put('84', f.reverseChargeOtherNetEur)
  put('85', rcOther)
  // A Kleinunternehmer deducts nothing (§ 19 Abs. 1 Satz 4 UStG until 2024; from 2025 his supplies are tax-free and § 15 Abs. 2 Satz 1 Nr. 1 excludes the deduction).
  const input66 = small ? 0 : f.inputVatEur
  const input61 = small ? 0 : ig19 + ig7
  const input67 = small ? 0 : rcEu + rcOther
  put('66', input66)
  put('61', input61)
  put('67', input67)
  const deduction = Math.max(0, input.specialPrepaymentDeductionEur ?? 0)
  put('39', deduction)
  const due = asCents(out19 + out7 + ig19 + ig7 + rcEu + rcOther - input66 - input61 - input67 - deduction)
  k['83'] = due
  return { kennzahlen: k, vatDueEur: due }
}

/**
 * § 18a Abs. 1 Satz 2: the Zusammenfassende Meldung is quarterly while the intra-EU supplies of goods
 * stayed at or below 50.000 € in the running and in each of the four quarters before; otherwise monthly.
 * `goodsByQuarterEur` lists the running quarter first, then the four before it.
 */
export function ecSalesListPeriod(input: { readonly goodsByQuarterEur: readonly number[] }): 'monat' | 'quartal' {
  return input.goodsByQuarterEur.slice(0, 5).some((q) => q > 50_000) ? 'monat' : 'quartal'
}

/**
 * § 18a Abs. 1 Satz 3 UStG: a quarterly filer whose supplies of goods (and § 25b Abs. 2 supplies) pass 50.000 € in
 * the course of the running quarter files a ZM by the 25th after the month they passed it, for that month and the
 * months of the quarter before it; monthly from then on. `goodsByMonthEur` lists the running quarter's months so far.
 */
export function ecSalesListInQuarter(input: { readonly goodsByMonthEur: readonly number[]; readonly fourQuartersBeforeEur: readonly number[] }):
  | { readonly period: 'monat'; readonly reason: 'vorquartale' }
  | { readonly period: 'quartal' }
  | { readonly period: 'monat'; readonly reason: 'im_quartal'; readonly monthOfQuarter: number } {
  return ecSalesListInQuarterCents({ goodsByMonthEur: input.goodsByMonthEur.map(centsFromEuro), fourQuartersBeforeEur: input.fourQuartersBeforeEur.map(centsFromEuro) })
}

/** Period of the Zusammenfassende Meldung for intra-EU supplies (§ 18a Abs. 1 UStG). */
export function ecSalesListInQuarterCents(input: { readonly goodsByMonthEur: readonly Cents[]; readonly fourQuartersBeforeEur: readonly Cents[] }): ReturnType<typeof ecSalesListInQuarter> {
  if (input.fourQuartersBeforeEur.slice(0, 4).some((q) => q > centsFromEuro(50_000))) return { period: 'monat', reason: 'vorquartale' }
  let sum = 0
  for (let i = 0; i < Math.min(3, input.goodsByMonthEur.length); i++) {
    sum += input.goodsByMonthEur[i] ?? 0
    if (sum > centsFromEuro(50_000)) return { period: 'monat', reason: 'im_quartal', monthOfQuarter: i + 1 }
  }
  return { period: 'quartal' }
}
