import {
  SOLI_EXEMPTION_LIMITS,
  TAX_YEARS,
  type IncomeTaxYear,
  type SoliExemptionLimits,
  type TariffCoefficients,
} from './tax-years'

/** § 4 Satz 1 SolZG: 5,5 % of the assessment basis; Satz 2: at most 11,9 % of what lies above the exemption limit. */
const SOLI_RATE_PER_MILLE = 55
const SOLI_RELIEF_RATE_PER_MILLE = 119
export const SOLI_RATE = SOLI_RATE_PER_MILLE / 1000

export type ChurchTaxFactor = 0 | 0.08 | 0.09

const CHURCH_TAX_FACTORS: readonly number[] = [0, 0.08, 0.09]

export function isChurchTaxFactor(value: number): value is ChurchTaxFactor {
  return CHURCH_TAX_FACTORS.includes(value)
}

export function soliExemptionLimits(year: number): SoliExemptionLimits {
  assertSupportedYear(year)
  return SOLI_EXEMPTION_LIMITS[year]
}

export function isSupportedIncomeTaxYear(year: number): year is IncomeTaxYear {
  return Number.isInteger(year) && Object.prototype.hasOwnProperty.call(TAX_YEARS, year)
}

export function zoneBoundaries(year: number): readonly [number, number, number] {
  assertSupportedYear(year)
  const c = TAX_YEARS[year]
  return [c.zone2Upper, c.zone3Upper, c.zone4Upper]
}

/** The input guards shared by every entry point, so a rule is written once and the messages agree. */
function assertTaxableIncome(value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError('taxableIncome must be a finite number')
  }
  if (value < 0) {
    throw new RangeError('taxableIncome must not be negative')
  }
}

function assertSupportedYear(year: number): asserts year is IncomeTaxYear {
  if (!isSupportedIncomeTaxYear(year)) {
    throw new RangeError(`Unsupported tax year for §32a EStG: ${year}`)
  }
}

/** The tariff formula of § 32a Abs. 1 EStG for whole euros: five zones, the first two quadratic. */
function basicTariff(taxableIncome: number, c: TariffCoefficients): number {
  if (taxableIncome <= c.basicAllowance) return 0
  if (taxableIncome <= c.zone2Upper) {
    const y = (taxableIncome - c.basicAllowance) / 10000
    return (c.zone2C1 * y + c.zone2C2) * y
  }
  if (taxableIncome <= c.zone3Upper) {
    const z = (taxableIncome - c.zone2Upper) / 10000
    return (c.zone3C1 * z + c.zone3C2) * z + c.zone3Const
  }
  // Zones 4 and 5 in whole cents: the float product 0,42 × 78.069 − 9.972,98 lands at 22.815,9999…
  // instead of 22.816 and floors a euro too low (2023, every 50 € from 78.069 €; found by the PAP
  // comparison in pap-reference.test.ts). Rate × taxableIncome − subtrahend in cents is exact.
  if (taxableIncome <= c.zone4Upper) {
    return (taxableIncome * inCents(c.zone4Rate) - inCents(c.zone4Sub)) / 100
  }
  return (taxableIncome * inCents(c.zone5Rate) - inCents(c.zone5Sub)) / 100
}

/** A coefficient with two decimals as whole cents (0,42 → 42; 9.972,98 → 997.298). */
function inCents(value: number): number {
  return Math.round(value * 100)
}

/**
 * Tarifliche Einkommensteuer (Grundtarif, § 32a Abs. 1 EStG) in whole euros, rounded down.
 * Cents in the taxable income are dropped first, as the law has it.
 *
 * @param taxableIncome zu versteuerndes Einkommen in euros, not negative.
 * @throws RangeError for a negative or non-finite income or a year outside the supported tax years.
 */
export function incomeTax(taxableIncome: number, year: number): number {
  assertTaxableIncome(taxableIncome)
  assertSupportedYear(year)
  return Math.floor(basicTariff(Math.floor(taxableIncome), TAX_YEARS[year]))
}

/**
 * Splittingtarif (§ 32a Abs. 5 EStG) for spouses assessed jointly: twice the Grundtarif on half the
 * joint income. Only the sum counts, so it does not matter how the two incomes are split.
 *
 * @param incomeA zu versteuerndes Einkommen of one spouse in euros.
 * @param incomeB zu versteuerndes Einkommen of the other spouse in euros.
 * @throws RangeError for a negative or non-finite income or a year outside the supported tax years.
 */
export function splittingTariff(incomeA: number, incomeB: number, year: number): number {
  assertTaxableIncome(incomeA)
  assertTaxableIncome(incomeB)
  // incomeTax validates the year for the shared tariff.
  const half = Math.floor((incomeA + incomeB) / 2)
  return 2 * incomeTax(half, year)
}

/**
 * § 32b Abs. 2 EStG on a given tariff: the tax on the zvE at the average rate that the tariff gives for the zvE plus
 * the amount under the progression clause. The special rate is used unrounded and the tax rounded down to whole
 * euros like the tariff (H 32b and H 34.2 EStH print the rate to four decimals only as a display). `tariff` is the
 * plain tariff (Grund- or Splittingtarif); the estimates and § 34 (`withSpecialTariffs`) compose it here.
 *
 * A negative amount is a repayment of benefits above those received in the year: the zvE for the rate is „vermindert“
 * (Abs. 2 Satz 1), the negativer Progressionsvorbehalt of R 32b Abs. 3 Satz 2 EStR and H 32b Fall B. The special rate
 * does not go below 0 % (H 32b „Ausländische Verluste“, BFH 25.05.1970): a zvE for the rate of 0 € or less gives no tax.
 */
export function progressionClause(tariff: (taxableIncome: number) => number, taxableIncome: number, exemptIncome: number): number {
  if (!Number.isFinite(exemptIncome)) {
    throw new RangeError('exemptIncome must be a finite number')
  }
  const base = Math.floor(taxableIncome)
  const extra = Math.floor(exemptIncome)
  if (extra === 0) return tariff(base)
  const widened = base + extra
  if (base <= 0 || widened <= 0) return 0
  return Math.floor((base * tariff(widened)) / widened)
}

/**
 * Income tax under the progression clause (§ 32b EStG): wage replacement benefits (Arbeitslosengeld,
 * Elterngeld, Krankengeld …) are not taxed, but the rate of tax on the remaining taxable income is
 * the average rate that taxable income plus those benefits would bear (Abs. 2), on the Grund- or
 * the Splittingtarif of the year (`progressionClause`); a negative amount (benefits repaid) lowers the rate.
 */
export function progressionClauseTax(taxableIncome: number, exemptIncome: number, year: number, splitting = false): number {
  assertSupportedYear(year)
  return progressionClause((value: number) => (splitting ? splittingTariff(value, 0, year) : incomeTax(value, year)), taxableIncome, exemptIncome)
}


/**
 * The Solidaritätszuschlag in euros, cents included as the notice has them: `solidaritySurchargeInCents` / 100.
 * There is one computation; this only changes the unit.
 */
export function solidaritySurcharge(assessmentBasis: number, exemptionLimit: number): number {
  if (!Number.isFinite(assessmentBasis) || !Number.isFinite(exemptionLimit)) {
    throw new RangeError('assessmentBasis and exemptionLimit must be finite numbers')
  }
  if (assessmentBasis < 0 || exemptionLimit < 0) {
    throw new RangeError('assessmentBasis and exemptionLimit must not be negative')
  }
  return solidaritySurchargeInCents(assessmentBasis, exemptionLimit) / 100
}

/**
 * The Solidaritätszuschlag in cents, as the notice sets it: 5,5 % of the tax, at most 11,9 % of what
 * lies above the exemption limit, fractions of a cent dropped (§ 4 SolZG).
 */
export function solidaritySurchargeInCents(assessmentBasis: number, exemptionLimit: number): number {
  if (!Number.isFinite(assessmentBasis) || !Number.isFinite(exemptionLimit) || assessmentBasis < 0 || exemptionLimit < 0) {
    throw new RangeError('assessmentBasis and exemptionLimit must be non-negative finite numbers')
  }
  const base = Math.floor(assessmentBasis)
  if (base <= exemptionLimit) return 0
  // Integer arithmetic in tenths of a cent keeps 11,9 % of 31.314 € at 3.726,36 € and not a float below it.
  const full = Math.floor((base * SOLI_RATE_PER_MILLE) / 10)
  const reduced = Math.floor(((base - exemptionLimit) * SOLI_RELIEF_RATE_PER_MILLE) / 10)
  return Math.min(full, reduced)
}

/** § 32d Abs. 1 EStG: 25 % of capital income not taxed at source, in whole euros (rounded down). */
export function capitalFlatTax(capitalIncomeEur: number, year: number): number {
  assertSupportedYear(year)
  if (!Number.isFinite(capitalIncomeEur) || capitalIncomeEur <= 0) return 0
  return Math.floor(Math.floor(capitalIncomeEur) * 0.25)
}

/** Soli on the flat tax in cents: 5,5 % from the first euro, without the exemption limit (§ 3 Abs. 3 SolZG). */
export function soliOnFlatTax(flatTaxEur: number): number {
  return Math.floor((Math.max(0, Math.floor(flatTaxEur)) * SOLI_RATE_PER_MILLE) / 10)
}

/**
 * Church tax (Kirchensteuer, § 51a EStG) on an income tax amount: the rate share, rounded down to whole
 * euros. The rate is 8 % (Bavaria, Baden-Württemberg) or 9 % (other states). A cap on the income
 * (Kappung) is not applied here.
 *
 * @throws RangeError for a negative or non-finite amount or a rate other than 0, 0.08 and 0.09.
 */
export function churchTaxAmount(incomeTaxAmount: number, rate: ChurchTaxFactor): number {
  if (!Number.isFinite(incomeTaxAmount) || incomeTaxAmount < 0) {
    throw new RangeError('incomeTaxAmount must be a non-negative finite number')
  }
  if (!isChurchTaxFactor(rate)) {
    throw new RangeError('church tax rate must be one of 0, 0.08, 0.09')
  }
  return Math.floor(incomeTaxAmount * rate)
}
