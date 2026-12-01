/**
 * The published entry point of `@steuereule/tarif` (built from this folder, see packages/tarif).
 * English names, one call, units in the type: the German terms stay in the comments with their § so
 * a reader can find the rule. Everything else in `tarif.ts` is an internal building block.
 */
import {
  incomeTax,
  isChurchTaxFactor,
  isSupportedIncomeTaxYear,
  kirchensteuer,
  soliExemptionLimits,
  solidaritaetszuschlag,
  splittingTariff,
  type ChurchTaxFactor,
  type IncomeTaxYear,
} from './tarif.js'

export type { ChurchTaxFactor, IncomeTaxYear }

/** The tax years the tariff has been verified for against the BMF calculator. */
export const SUPPORTED_TAX_YEARS: readonly IncomeTaxYear[] = [2022, 2023, 2024, 2025, 2026]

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
  const surcharge = solidaritaetszuschlag(tax, filing === 'joint' ? limits.joint : limits.single)
  const church = kirchensteuer(tax, churchTaxRate)
  return {
    incomeTax: tax,
    solidaritySurcharge: surcharge,
    churchTax: church,
    total: Math.round((tax + surcharge + church) * 100) / 100,
  }
}
