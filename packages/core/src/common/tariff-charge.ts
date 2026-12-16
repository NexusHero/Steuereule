import { asCents, centsFromEuro, floorShare, FULL_PERCENT, WHOLE_EURO, type Cents } from './cents'
import { incomeTax, isSupportedIncomeTaxYear, isChurchTaxFactor, solidaritaetszuschlagInCents, soliExemptionLimits, type ChurchTaxFactor, type FilingStatus, type IncomeTaxYear } from '../math/tarif'

/** Only whole euros enter the statutory table, after splitting the base. */
export function incomeTaxCents(taxable: Cents, year: IncomeTaxYear, filing: FilingStatus): Cents {
  if (taxable < 0) throw new RangeError('zvE must not be negative')
  const divisor = filing === 'joint' ? 2 : 1
  const base = floorShare(taxable, 1, divisor, WHOLE_EURO)
  return centsFromEuro(divisor * incomeTax(base / WHOLE_EURO, year))
}

/** Round the tariff base down to whole euros after splitting. Retain the surcharge in cents. */
export function tariffChargeCents(taxable: Cents, year: IncomeTaxYear, filing: FilingStatus, churchRate: ChurchTaxFactor): Cents {
  if (!isChurchTaxFactor(churchRate)) throw new RangeError('church tax rate must be one of 0, 0.08, 0.09')
  const income = incomeTaxCents(taxable, year, filing)
  const tax = income / WHOLE_EURO
  const limits = soliExemptionLimits(year)
  const surcharge = solidaritaetszuschlagInCents(tax, filing === 'joint' ? limits.joint : limits.single)
  const church = floorShare(income, churchRate * FULL_PERCENT, FULL_PERCENT, WHOLE_EURO)
  return asCents(income + surcharge + church)
}

/** The chosen tariff takes assessed and estimated history amounts in cents. */
export function tariffForCents(filingType: 'einzel' | 'zusammen', year: number) {
  if (!isSupportedIncomeTaxYear(year)) throw new RangeError('Unsupported history year')
  return (taxableIncome: number) => incomeTaxCents(asCents(Math.max(0, taxableIncome)), year, filingType === 'zusammen' ? 'joint' : 'single')
}
