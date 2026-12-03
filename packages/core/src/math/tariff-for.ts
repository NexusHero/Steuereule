import { incomeTax, splittingTariff } from './tarif'

/**
 * The income tax tariff of § 32a EStG for the way of filing: the basic tariff (Abs. 1) for a single return, the
 * splitting tariff (Abs. 5) for a joint one. The one place that chooses between the two.
 */
export function tariffFor(filingType: 'einzel' | 'zusammen', year: number): (taxableIncome: number) => number {
  return filingType === 'zusammen' ? (taxableIncome) => splittingTariff(taxableIncome, 0, year) : (taxableIncome) => incomeTax(taxableIncome, year)
}
