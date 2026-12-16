/**
 * The public API of `@steuereule/tarif`: one call for the common case (`calculateIncomeTax`), the wage tax an
 * employer withholds (`calculateWageTax`, `calculateFactor`), and the building blocks of the income tax, for callers who need a single step. English names with the German
 * term and the § in the comments, so a reader finds the rule.
 */
import {
  incomeTax,
  isChurchTaxFactor,
  isSupportedIncomeTaxYear,
  churchTaxAmount,
  soliExemptionLimits,
  solidaritySurchargeInCents,
  splittingTariff,
  type ChurchTaxFactor,
} from './tarif'
import { TAX_YEARS, type IncomeTaxYear } from './tax-years'

export {
  SOLI_RATE,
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
} from './tarif'
export type { ChurchTaxFactor } from './tarif'
export { TAX_YEARS } from './tax-years'
export { WAGE_TAX_YEARS, calculateFactor, calculateFactorFromCents, calculateWageTax, calculateWageTaxInCents, isWageTaxYear } from './wage-tax/wage-tax'
export type {
  CareInsurance,
  FactorInput,
  FactorPartner,
  FactorResult,
  PayPeriod,
  TaxClass,
  WageTaxInput,
  WageTaxResult,
  WageTaxYear,
} from './wage-tax/wage-tax'
export type { IncomeTaxYear, SoliExemptionLimits, TariffCoefficients } from './tax-years'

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
  const joint = filing === 'joint'
  const tax = joint ? splittingTariff(taxableIncome, 0, year) : incomeTax(taxableIncome, year)
  const limits = soliExemptionLimits(year)
  const surchargeInCents = solidaritySurchargeInCents(tax, joint ? limits.joint : limits.single)
  const church = churchTaxAmount(tax, churchTaxRate)
  return {
    incomeTax: tax,
    solidaritySurcharge: surchargeInCents / 100,
    churchTax: church,
    // Added up in whole cents, so the sum carries no float noise.
    total: (tax * 100 + surchargeInCents + church * 100) / 100,
  }
}
