export type IncomeTaxYear = 2022 | 2023 | 2024 | 2025 | 2026

export interface TariffCoefficients {
  readonly basicAllowance: number
  readonly zone2Upper: number
  readonly zone2C1: number
  readonly zone2C2: number
  readonly zone3Upper: number
  readonly zone3C1: number
  readonly zone3C2: number
  readonly zone3Const: number
  readonly zone4Upper: number
  readonly zone4Rate: number
  readonly zone4Sub: number
  readonly zone5Rate: number
  readonly zone5Sub: number
}

/**
 * § 32a Abs. 1 EStG per Veranlagungszeitraum. Sources of each year:
 * - 2026: checked against the current text of § 32a Abs. 1 EStG on gesetze-im-internet.de (Grundfreibetrag
 *   12.348 €, applicable from VZ 2026 by § 52 Abs. 1 EStG). The amending law and its BGBl reference: source to verify.
 * - 2022, 2024, 2025: amending law and BGBl reference: source to verify (expected: Steuerentlastungsgesetz 2022;
 *   for 2024 and 2025 the Steuerfortentwicklungsgesetz — not confirmed on an official page).
 * - 2023: Inflationsausgleichsgesetz (see below); its BGBl reference: source to verify.
 */
export const TAX_YEARS: Readonly<Record<IncomeTaxYear, TariffCoefficients>> = {
  2022: {
    basicAllowance: 10347,
    zone2Upper: 14926,
    zone2C1: 1088.67,
    zone2C2: 1400,
    zone3Upper: 58596,
    zone3C1: 206.43,
    zone3C2: 2397,
    zone3Const: 869.32,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 9336.45,
    zone5Rate: 0.45,
    zone5Sub: 17671.2,
  },
  2023: {
    basicAllowance: 10908,
    zone2Upper: 15999,
    // § 32a EStG 2023 (Inflationsausgleichsgesetz): 979,18 / 192,59 / 966,53. The 2021 values
    // stood here before and overstated the tax between 10.909 € and 62.809 € (#450 Teil 6).
    zone2C1: 979.18,
    zone2C2: 1400,
    zone3Upper: 62809,
    zone3C1: 192.59,
    zone3C2: 2397,
    zone3Const: 966.53,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 9972.98,
    zone5Rate: 0.45,
    zone5Sub: 18307.73,
  },
  2024: {
    basicAllowance: 11784,
    zone2Upper: 17005,
    zone2C1: 954.8,
    zone2C2: 1400,
    zone3Upper: 66760,
    zone3C1: 181.19,
    zone3C2: 2397,
    zone3Const: 991.21,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 10636.31,
    zone5Rate: 0.45,
    zone5Sub: 18971.06,
  },
  2025: {
    basicAllowance: 12096,
    zone2Upper: 17443,
    zone2C1: 932.3,
    zone2C2: 1400,
    zone3Upper: 68480,
    zone3C1: 176.64,
    zone3C2: 2397,
    zone3Const: 1015.13,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 10911.92,
    zone5Rate: 0.45,
    zone5Sub: 19246.67,
  },
  2026: {
    basicAllowance: 12348,
    zone2Upper: 17799,
    zone2C1: 914.51,
    zone2C2: 1400,
    zone3Upper: 69878,
    zone3C1: 173.1,
    zone3C2: 2397,
    zone3Const: 1034.87,
    zone4Upper: 277825,
    zone4Rate: 0.42,
    zone4Sub: 11135.63,
    zone5Rate: 0.45,
    zone5Sub: 19470.38,
  },
}

/** Solidaritätszuschlag-Freigrenzen (§3 Abs. 3 SolZG) je Jahr: Einzel- / Zusammenveranlagung. */
export interface SoliExemptionLimits {
  readonly single: number
  readonly joint: number
}

/**
 * § 3 Abs. 3 SolZG per year. 2026: 20.350 € checked against the current § 3 Abs. 3 Satz 1 Nr. 2 SolZG on
 * gesetze-im-internet.de; the amending laws of every year and their BGBl references: source to verify.
 */
const SOLI_EXEMPTION_LIMITS: Readonly<Record<IncomeTaxYear, SoliExemptionLimits>> = {
  2022: { single: 16956, joint: 33912 },
  2023: { single: 17543, joint: 35086 },
  2024: { single: 18130, joint: 36260 },
  2025: { single: 19950, joint: 39900 },
  2026: { single: 20350, joint: 40700 },
}

/** § 4 Satz 1 SolZG: 5,5 % of the assessment basis; Satz 2: at most 11,9 % of what lies above the exemption limit. */
const SOLI_RATE_PER_MILLE = 55
const SOLI_RELIEF_RATE_PER_MILLE = 119
export const SOLI_RATE = SOLI_RATE_PER_MILLE / 1000

export type ChurchTaxFactor = 0 | 0.08 | 0.09

const CHURCH_TAX_FACTORS: readonly number[] = [0, 0.08, 0.09]

export function isChurchTaxFactor(value: number): value is ChurchTaxFactor {
  return CHURCH_TAX_FACTORS.includes(value)
}

export function soliExemptionLimits(year: IncomeTaxYear): SoliExemptionLimits {
  return SOLI_EXEMPTION_LIMITS[year]
}

export function isSupportedIncomeTaxYear(year: number): year is IncomeTaxYear {
  return Number.isInteger(year) && Object.prototype.hasOwnProperty.call(TAX_YEARS, year)
}

export function zoneBoundaries(year: IncomeTaxYear): readonly [number, number, number] {
  const c = TAX_YEARS[year]
  return [c.zone2Upper, c.zone3Upper, c.zone4Upper]
}

function basicTariff(zvE: number, c: TariffCoefficients): number {
  if (zvE <= c.basicAllowance) return 0
  if (zvE <= c.zone2Upper) {
    const y = (zvE - c.basicAllowance) / 10000
    return (c.zone2C1 * y + c.zone2C2) * y
  }
  if (zvE <= c.zone3Upper) {
    const z = (zvE - c.zone2Upper) / 10000
    return (c.zone3C1 * z + c.zone3C2) * z + c.zone3Const
  }
  // Zones 4 and 5 in whole cents: the float product 0,42 × 78.069 − 9.972,98 lands at 22.815,9999…
  // instead of 22.816 and floors a euro too low (2023, every 50 € from 78.069 €; found by the PAP
  // comparison in pap-reference.test.ts). Rate × zvE − subtrahend in cents is exact.
  if (zvE <= c.zone4Upper) {
    return (zvE * inCents(c.zone4Rate) - inCents(c.zone4Sub)) / 100
  }
  return (zvE * inCents(c.zone5Rate) - inCents(c.zone5Sub)) / 100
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
  if (!Number.isFinite(taxableIncome)) {
    throw new RangeError('taxableIncome must be a finite number')
  }
  if (taxableIncome < 0) {
    throw new RangeError('taxableIncome must not be negative')
  }
  if (!isSupportedIncomeTaxYear(year)) {
    throw new RangeError(`Unsupported tax year for §32a EStG: ${year}`)
  }

  const zvE = Math.floor(taxableIncome)
  return Math.floor(basicTariff(zvE, TAX_YEARS[year]))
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
  if (!Number.isFinite(incomeA) || !Number.isFinite(incomeB)) {
    throw new RangeError('taxableIncome must be a finite number')
  }
  if (incomeA < 0 || incomeB < 0) {
    throw new RangeError('taxableIncome must not be negative')
  }
  if (!isSupportedIncomeTaxYear(year)) {
    throw new RangeError(`Unsupported tax year for §32a EStG: ${year}`)
  }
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
export function progressionClause(tariff: (zvE: number) => number, zvE: number, exemptIncome: number): number {
  if (!Number.isFinite(exemptIncome)) {
    throw new RangeError('exemptIncome must be a finite number')
  }
  const base = Math.floor(zvE)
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
export function progressionClauseTax(zvE: number, exemptIncome: number, year: number, splitting = false): number {
  return progressionClause((value: number) => (splitting ? splittingTariff(value, 0, year) : incomeTax(value, year)), zvE, exemptIncome)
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
  if (!Number.isFinite(capitalIncomeEur) || capitalIncomeEur <= 0 || !isSupportedIncomeTaxYear(year)) return 0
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
