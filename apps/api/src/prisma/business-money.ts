import { asCents, centsFromEuro, euroFromCents } from '@steuereule/core'

const PREFIX = 'biz1:'
export const businessMoneyColumns = new Set([
  'vatPeriodFacts', 'disposalFacts', 'retainedFacts', 'tradeTaxInputs', 'lossFacts', 'partnershipShares',
])

// BusinessProfile JSON contains monetary amounts, dates, labels and switches. Refuse any
// unclassified number so a future year, rate or quantity cannot silently be scaled.
const amounts = new Set([
  'specialPrepaymentEur', 'priceEur', 'costsEur', 'capitalAccountEur',
  'requestedEur', 'carriedForwardEur', 'withdrawalsForRetainedTaxEur', 'carriedBackEur',
  'profitEur', 'baseAmountEur', 'tradeTaxEur', 'otherAdditionsEur', 'einheitswertEur',
  'otherDeductionsEur', 'lossCarriedForwardEur', 'debtChargesEur', 'annuitiesEur',
  'silentPartnerSharesEur', 'rentMovableEur', 'rentMovableLowEmissionEur', 'rentImmovableEur', 'licencesEur',
])

function mapAmounts(raw: string, convert: (value: number) => number): string {
  const convertNumber = (value: unknown) => {
    if (typeof value !== 'number') throw new TypeError('Expected a business amount')
    return convert(value)
  }
  function visit(key: string, value: unknown): unknown {
    if (value === null) return null
    if (amounts.has(key)) return convertNumber(value)
    if (key === 'roomEur') {
      if (!Array.isArray(value) || value.length > 2) throw new TypeError('Invalid loss carry-back amounts')
      return value.map(convertNumber)
    }
    if (Array.isArray(value)) return value.map(row => visit('', row))
    if (typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([field, entry]) => [field, visit(field, entry)]))
    if (typeof value === 'number') throw new TypeError('Unknown numeric business field')
    return value
  }
  return JSON.stringify(visit('', JSON.parse(raw)))
}

export function readBusinessFacts(raw: string | null): string | null {
  if (raw === null) return null
  return raw.startsWith(PREFIX) ? mapAmounts(raw.slice(PREFIX.length), asCents) : mapAmounts(raw, centsFromEuro)
}

export function storeBusinessFacts(raw: string | null, minor: boolean): string | null {
  if (raw === null) return null
  if (minor) return PREFIX + mapAmounts(raw, asCents)
  return mapAmounts(raw, amount => {
    const value = euroFromCents(asCents(amount))
    if (centsFromEuro(value) !== amount) throw new RangeError('Lossy business amount')
    return value
  })
}
