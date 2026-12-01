/**
 * The public API of `@steuereule/tarif`: one call for the common case (`calculateIncomeTax`) and the
 * building blocks it is made of, for callers who need a single step. English names with the German
 * term and the § in the comments, so a reader finds the rule.
 */
import {
  TAX_YEARS,
  incomeTax,
  isChurchTaxFactor,
  isSupportedIncomeTaxYear,
  churchTaxAmount,
  soliExemptionLimits,
  solidaritySurcharge,
  splittingTariff,
  type ChurchTaxFactor,
  type IncomeTaxYear,
} from './tarif.js'

export {
  SOLI_RATE,
  TAX_YEARS,
  capitalFlatTax,
  churchTaxAmount,
  incomeTax,
  isChurchTaxFactor,
  isSupportedIncomeTaxYear,
  progressionClause,
  progressionClauseTax,
  soliExemptionLimits,
  soliOnFlatTax,
  solidaritySurcharge,
  solidaritySurchargeInCents,
  splittingTariff,
  zoneBoundaries,
} from './tarif.js'
export type { ChurchTaxFactor, IncomeTaxYear, SoliExemptionLimits, TariffCoefficients } from './tarif.js'

/** The tax years the tariff has been verified for against the BMF calculator. */
export const SUPPORTED_TAX_YEARS: readonly IncomeTaxYear[] = Object.keys(TAX_YEARS).map(Number) as IncomeTaxYear[]

/** `single`: Grundtarif. `joint`: Splittingtarif for married couples assessed jointly (§ 32a Abs. 5 EStG). */
export type FilingStatus = 'single' | 'joint'

export interface IncomeTaxInput {
  /** Zu versteuerndes Einkommen (zvE) in euros. For `joint` filers: the combined income of both spouses. */
  readonly taxableIncome: number
  readonly year: IncomeTaxYear
  /** Default `single`. */
  readonly filing?: FilingStatus
  /** Kirchensteuer rate on the income tax: 0.08 (Bavaria, Baden-Württemberg) or 0.09. Default 0 (no church tax). */
  readonly churchTaxRate?: ChurchTaxFactor
}

export interface IncomeTaxResult {
  /** Tarifliche Einkommensteuer (§ 32a EStG) in whole euros, rounded down. */
  readonly incomeTax: number
  /** Solidaritätszuschlag (§ 4 SolZG) in euros with cents, 0 below the exemption limit. */
  readonly solidaritySurcharge: number
  /** Kirchensteuer in whole euros, rounded down. */
  readonly churchTax: number
  /** The three amounts added up, in euros. */
  readonly total: number
}

/**
 * The tariff income tax with solidarity surcharge and church tax for one year.
 *
 * It computes the tax on the taxable income as given. Child allowances (Kinderfreibeträge), the
 * Günstigerprüfung and the reduction of the surcharge base by them are not part of it.
 *
 * @throws RangeError for a negative or non-finite income, a year outside `SUPPORTED_TAX_YEARS` or a church tax rate other than 0, 0.08 and 0.09.
 */
export function calculateIncomeTax(input: IncomeTaxInput): IncomeTaxResult {
  const { taxableIncome, year, filing = 'single', churchTaxRate = 0 } = input
  if (!isSupportedIncomeTaxYear(year)) {
    throw new RangeError(`Unsupported tax year: ${String(year)}. Supported: ${SUPPORTED_TAX_YEARS.join(', ')}`)
  }
  if (!isChurchTaxFactor(churchTaxRate)) {
    throw new RangeError('churchTaxRate must be 0, 0.08 or 0.09')
  }
  const tax = filing === 'joint' ? splittingTariff(taxableIncome / 2, taxableIncome / 2, year) : incomeTax(taxableIncome, year)
  const limits = soliExemptionLimits(year)
  const surcharge = solidaritySurcharge(tax, filing === 'joint' ? limits.joint : limits.single)
  const church = churchTaxAmount(tax, churchTaxRate)
  return {
    incomeTax: tax,
    solidaritySurcharge: surcharge,
    churchTax: church,
    total: Math.round((tax + surcharge + church) * 100) / 100,
  }
}
