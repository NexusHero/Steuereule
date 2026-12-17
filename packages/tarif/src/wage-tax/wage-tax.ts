/**
 * The Lohnsteuer an employer withholds (§ 38 ff. EStG), computed by the BMF's Programmablaufplan (PAP, § 39b Abs. 6
 * EStG) itself: the pseudocode the BMF publishes, translated statement for statement into `generated/` (see
 * `pap-compiler.ts`). This module only maps plain inputs to the PAP's inputs and its outputs (in cents) back to euros.
 *
 * Years: those whose PAP the BMF publishes as pseudocode, 2025 and 2026. For 2022 to 2024 the BMF publishes no
 * pseudocode any more (only the PDF of the PAP, and two PAPs within 2023 and within 2024), so those years are not
 * offered rather than transcribed by hand.
 *
 * Scope: an employee with a regular wage (laufender Arbeitslohn), statutory pension, unemployment, health and care
 * insurance, without Versorgungsbezüge, Altersentlastungsbetrag, sonstige Bezüge or a Freibetrag on the
 * Lohnsteuerabzugsmerkmale. The PAP computes all of those; this API does not pass them yet.
 */
import { BigDecimal } from './big-decimal'
import { Lohnsteuer2025 } from './generated/Lohnsteuer2025'
import { Lohnsteuer2026 } from './generated/Lohnsteuer2026'
import { isChurchTaxFactor, splittingTariff, type ChurchTaxFactor } from '../tarif'

export type WageTaxYear = 2025 | 2026

/** The years with a BMF pseudocode of the PAP, checked against the BMF Lohnsteuerrechner. */
export const WAGE_TAX_YEARS: readonly WageTaxYear[] = [2025, 2026]

/** Steuerklasse I to VI (§ 38b Abs. 1 EStG). */
export type TaxClass = 1 | 2 | 3 | 4 | 5 | 6

/** Lohnzahlungszeitraum: the wage and the tax are for a month or for the calendar year. */
export type PayPeriod = 'month' | 'year'

export interface CareInsurance {
  /** Beitragszuschlag für Kinderlose (§ 55 Abs. 3 SGB XI). Default false. */
  readonly childlessSurcharge?: boolean
  /** The higher employee share in Saxony (§ 58 Abs. 3 SGB XI). Default false. */
  readonly saxony?: boolean
  /** Beitragsabschläge for the 2nd to 5th child under 25 (§ 55 Abs. 3 SGB XI): 0 to 4. Default 0. */
  readonly childDiscounts?: 0 | 1 | 2 | 3 | 4
}

export interface WageTaxInput {
  readonly year: WageTaxYear
  readonly taxClass: TaxClass
  /**
   * Faktor (§ 39f EStG), only with tax class IV: below 1, at most three decimals. Without it class IV is plain IV.
   */
  readonly factor?: number
  /** Gross wage of the pay period in euros (cents allowed). */
  readonly gross: number
  /** Default `month`. */
  readonly period?: PayPeriod
  /** Zahl der Kinderfreibeträge (§ 38b Abs. 2 EStG) in steps of 0,5, only in classes I to IV. Default 0. */
  readonly childAllowances?: number
  /** Kirchensteuer rate: 0.08 (Bavaria, Baden-Württemberg) or 0.09. Default 0. */
  readonly churchTaxRate?: ChurchTaxFactor
  /** Kassenindividueller Zusatzbeitragssatz of the statutory health insurance in percent, e.g. 2.9. */
  readonly healthAdditionalRate: number
  readonly care?: CareInsurance
}

export interface WageTaxResult {
  /** Lohnsteuer of the pay period in euros with cents (PAP output LSTLZZ). */
  readonly wageTax: number
  /** Solidaritätszuschlag of the pay period in euros with cents (SOLZLZZ). */
  readonly solidaritySurcharge: number
  /** Bemessungsgrundlage of the Kirchenlohnsteuer in euros with cents (BK): the wage tax after child allowances. */
  readonly churchTaxBase: number
  /** Kirchenlohnsteuer: the base times the rate, cents dropped. */
  readonly churchTax: number
}

type Pap = Lohnsteuer2025 | Lohnsteuer2026

const PAPS: Readonly<Record<WageTaxYear, () => Pap>> = {
  2025: () => new Lohnsteuer2025(),
  2026: () => new Lohnsteuer2026(),
}

export function isWageTaxYear(year: number): year is WageTaxYear {
  return (WAGE_TAX_YEARS as readonly number[]).includes(year)
}

function decimals(value: number): number {
  const [, fraction = ''] = String(value).split('.')
  return fraction.length
}

function checkAmount(name: string, value: number, places = 2): void {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be a finite amount ≥ 0`)
  if (decimals(value) > places) throw new RangeError(`${name} has more than ${places} decimals`)
}

function checkInput(input: WageTaxInput): void {
  const { year, taxClass, factor, childAllowances = 0, churchTaxRate = 0, care = {} } = input
  if (!isWageTaxYear(year)) throw new RangeError(`No wage tax for ${String(year)}. Supported: ${WAGE_TAX_YEARS.join(', ')}`)
  if (![1, 2, 3, 4, 5, 6].includes(taxClass)) throw new RangeError('taxClass must be 1 to 6')
  if (factor !== undefined) {
    if (taxClass !== 4) throw new RangeError('a factor (§ 39f EStG) goes only with tax class IV')
    if (!Number.isFinite(factor) || factor <= 0 || factor >= 1 || decimals(factor) > 3) {
      throw new RangeError('the factor must be above 0 and below 1, with at most three decimals (§ 39f Abs. 1 EStG)')
    }
  }
  checkAmount('gross', input.gross)
  if (!Number.isInteger(childAllowances * 2) || childAllowances < 0) throw new RangeError('childAllowances must be a multiple of 0.5')
  if (childAllowances > 0 && taxClass > 4) throw new RangeError('child allowances count only in tax classes I to IV (§ 38b Abs. 2 EStG)')
  if (!isChurchTaxFactor(churchTaxRate)) throw new RangeError('churchTaxRate must be 0, 0.08 or 0.09')
  checkAmount('healthAdditionalRate', input.healthAdditionalRate)
  if (![0, 1, 2, 3, 4].includes(care.childDiscounts ?? 0)) throw new RangeError('care.childDiscounts must be 0 to 4')
}

/** The PAP of the year with the inputs set, run. */
function runPap(input: WageTaxInput, unit: 'cent' | 'euro'): Pap {
  checkInput(input)
  const { taxClass, factor, gross, period = 'month', childAllowances = 0, care = {} } = input
  const pap = PAPS[input.year]()
  pap.LZZ = PAY_PERIOD[period]
  pap.STKL = taxClass
  // af stays at the PAP's default 1 (Faktorverfahren on); f = 1 is the tax without a factor.
  pap.f = factor ?? 1
  if (unit === 'cent' && !Number.isSafeInteger(gross)) throw new RangeError('grossCent must be a whole number of cents')
  pap.RE4 = unit === 'cent' ? BigDecimal.valueOf(gross) : cents(gross)
  pap.ZKF = BigDecimal.valueOf(childAllowances)
  pap.R = (input.churchTaxRate ?? 0) > 0 ? 1 : 0
  pap.KVZ = BigDecimal.valueOf(input.healthAdditionalRate)
  pap.PKV = 0
  pap.KRV = 0
  pap.PVZ = care.childlessSurcharge ? 1 : 0
  pap.PVS = care.saxony ? 1 : 0
  pap.PVA = BigDecimal.valueOf(care.childDiscounts ?? 0)
  // Born 1980 in the BMF's own default case: no Altersentlastungsbetrag.
  pap.ALTER1 = 0
  pap.run()
  return pap
}

/** LZZ of the PAP: 1 = year, 2 = month. */
const PAY_PERIOD: Readonly<Record<PayPeriod, number>> = { year: 1, month: 2 }

function cents(amount: number): BigDecimal {
  return BigDecimal.valueOf(amount).multiply(BigDecimal.valueOf(100))
}

function euros(amount: BigDecimal): number {
  return amount.divide(BigDecimal.valueOf(100)).toNumber()
}

/**
 * The Lohnsteuer, Solidaritätszuschlag and Kirchenlohnsteuer an employer withholds for one pay period.
 *
 * @throws RangeError for a year without a PAP, a factor outside class IV or not below 1, a negative or non-finite
 *   amount, an amount with more than two decimals, child allowances in class V or VI, or another church tax rate.
 */
export function calculateWageTax(input: WageTaxInput): WageTaxResult {
  return payroll(input, 'euro', euros)
}

function payroll(input: WageTaxInput, unit: 'cent' | 'euro', output: (amount: BigDecimal) => number): WageTaxResult {
  const pap = runPap(input, unit)
  // Without a church (R = 0) the PAP leaves BK at 0, so the product is 0 too.
  const rate = input.churchTaxRate ?? 0
  return {
    wageTax: output(pap.LSTLZZ),
    solidaritySurcharge: output(pap.SOLZLZZ),
    churchTaxBase: output(pap.BK),
    churchTax: output(pap.BK.multiply(BigDecimal.valueOf(rate)).setScale(0, BigDecimal.ROUND_DOWN)),
  }
}

/** Monthly or annual payroll via the PAP's native integer-cent input and output fields. */
export function calculateWageTaxInCents({ grossCent, ...options }: Omit<WageTaxInput, 'gross'> & { readonly grossCent: number }) {
  const result = payroll({ ...options, gross: grossCent }, 'cent', (value) => value.toNumber())
  return {
    wageTaxCent: result.wageTax,
    solidaritySurchargeCent: result.solidaritySurcharge,
    churchTaxBaseCent: result.churchTaxBase,
    churchTaxCent: result.churchTax,
  }
}

export interface FactorPartner {
  /** Voraussichtlicher Jahresarbeitslohn of the first employment in euros (§ 39f Abs. 1 Satz 6 EStG). */
  readonly annualGross: number
  /** Zusatzbeitragssatz of the statutory health insurance in percent. */
  readonly healthAdditionalRate: number
  readonly care?: CareInsurance
}

export interface FactorInput {
  readonly year: WageTaxYear
  readonly partnerA: FactorPartner
  readonly partnerB: FactorPartner
}

export interface FactorResult {
  /** Y: voraussichtliche Einkommensteuer of both by the Splittingverfahren, in whole euros (§ 39f Abs. 1 Satz 3). */
  readonly expectedIncomeTax: number
  /** X: the sum of the annual Lohnsteuer of both in class IV, in whole euros (§ 39f Abs. 1 Satz 4). */
  readonly wageTaxClassIV: number
  /**
   * Y : X with three decimals without rounding (§ 39f Abs. 1 Satz 2); `null` where it is not below 1, because then
   * the Finanzamt forms no factor (Satz 1), or where X is 0.
   */
  readonly factor: number | null
}

/**
 * The factor of the Faktorverfahren (§ 39f EStG) the Finanzamt forms for spouses in class IV, as the BMF
 * Faktorverfahren calculator computes it: Y from the zu versteuernde Jahresbeträge the PAP derives from each wage
 * (the Abzugsbeträge of § 39b Abs. 2 EStG), X from the PAP in class IV for the year. Without Freibeträge (Satz 6).
 */
export function calculateFactor({ year, partnerA, partnerB }: FactorInput): FactorResult {
  return factorFor({ year, partnerA, partnerB }, 'euro')
}

/** Annual gross pay in cents. The § 39f factor still compares X and Y in whole euros. */
export function calculateFactorFromCents(input: { year: WageTaxYear; partnerA: FactorPartnerCents; partnerB: FactorPartnerCents }): FactorResult {
  const partner = ({ annualGrossCent, ...options }: FactorPartnerCents) => ({ ...options, annualGross: annualGrossCent })
  return factorFor({ year: input.year, partnerA: partner(input.partnerA), partnerB: partner(input.partnerB) }, 'cent')
}

type FactorPartnerCents = Omit<FactorPartner, 'annualGross'> & { readonly annualGrossCent: number }

function factorFor({ year, partnerA, partnerB }: FactorInput, unit: 'cent' | 'euro'): FactorResult {
  const annual = (p: FactorPartner) => runPap({ year, taxClass: 4, gross: p.annualGross, period: 'year', healthAdditionalRate: p.healthAdditionalRate, ...(p.care ? { care: p.care } : {}) }, unit)
  const a = annual(partnerA)
  const b = annual(partnerB)
  // The PAP's zvE carries cents; the Splittingtarif drops them from the joint amount, as UPTAB does.
  const jointTaxable = a.ZVE.add(b.ZVE).setScale(0, BigDecimal.ROUND_DOWN).toNumber()
  const y = splittingTariff(jointTaxable, 0, year)
  const x = a.LSTLZZ.add(b.LSTLZZ).divide(BigDecimal.valueOf(100)).setScale(0, BigDecimal.ROUND_DOWN)
  const factor = x.compareTo(BigDecimal.ZERO) === 0 ? null : BigDecimal.valueOf(y).divide(x, 3, BigDecimal.ROUND_DOWN)
  return {
    expectedIncomeTax: y,
    wageTaxClassIV: x.toNumber(),
    factor: factor !== null && factor.compareTo(BigDecimal.ONE) === -1 ? factor.toNumber() : null,
  }
}
