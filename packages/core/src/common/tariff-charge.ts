import { asCents, centsFromEuro, floorShare, FULL_PERCENT, WHOLE_EURO, type Cents } from './cents'
import { incomeTax, isChurchTaxFactor, solidaritaetszuschlagInCents, soliExemptionLimits, type ChurchTaxFactor, type FilingStatus, type IncomeTaxYear } from '../math/tarif'

/** Round the tariff base down to whole euros after splitting. Retain the surcharge in cents. */
export function tariffChargeCents(taxable: Cents, year: IncomeTaxYear, filing: FilingStatus, churchRate: ChurchTaxFactor): Cents {
  if (taxable < 0) throw new RangeError('zvE must not be negative')
  if (!isChurchTaxFactor(churchRate)) throw new RangeError('church tax rate must be one of 0, 0.08, 0.09')
  const divisor = filing === 'joint' ? 2 : 1
  const base = floorShare(taxable, 1, divisor, WHOLE_EURO)
  const tax = divisor * incomeTax(base / WHOLE_EURO, year)
  const limits = soliExemptionLimits(year)
  const surcharge = solidaritaetszuschlagInCents(tax, filing === 'joint' ? limits.joint : limits.single)
  const income = centsFromEuro(tax)
  const church = floorShare(income, churchRate * FULL_PERCENT, FULL_PERCENT, WHOLE_EURO)
  return asCents(income + surcharge + church)
}
