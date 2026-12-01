import { describe, expect, it } from 'vitest'
import { calculateIncomeTax, SUPPORTED_TAX_YEARS } from './public-api'
import { incomeTax, soliExemptionLimits, solidaritaetszuschlagInCents, splittingTariff } from './tarif'

describe('calculateIncomeTax: the published entry point', () => {
  it('returns the BMF value for a single filer and no surcharges below the exemption limit', () => {
    expect(calculateIncomeTax({ taxableIncome: 17798, year: 2026 })).toEqual({
      incomeTax: 1034,
      solidaritySurcharge: 0,
      churchTax: 0,
      total: 1034,
    })
  })

  it('uses the splitting tariff and the joint exemption limit for joint filers', () => {
    const result = calculateIncomeTax({ taxableIncome: 40000, year: 2026, filing: 'joint' })
    expect(result.incomeTax).toBe(splittingTariff(20000, 20000, 2026))
    expect(result.incomeTax).toBe(2 * incomeTax(20000, 2026))
  })

  it('charges the solidarity surcharge in cents above the exemption limit', () => {
    const tax = incomeTax(150000, 2026)
    const result = calculateIncomeTax({ taxableIncome: 150000, year: 2026 })
    expect(result.solidaritySurcharge).toBe(solidaritaetszuschlagInCents(tax, soliExemptionLimits(2026).single) / 100)
    expect(result.solidaritySurcharge).toBeGreaterThan(0)
  })

  it('adds church tax as a share of the income tax and sums everything in total', () => {
    const result = calculateIncomeTax({ taxableIncome: 60000, year: 2025, churchTaxRate: 0.09 })
    expect(result.churchTax).toBe(Math.floor(result.incomeTax * 0.09))
    expect(result.total).toBeCloseTo(result.incomeTax + result.solidaritySurcharge + result.churchTax, 2)
  })

  it('rejects an unsupported year, a negative income and an unknown church tax rate', () => {
    expect(() => calculateIncomeTax({ taxableIncome: 1000, year: 2019 as never })).toThrow(RangeError)
    expect(() => calculateIncomeTax({ taxableIncome: -1, year: 2026 })).toThrow(RangeError)
    expect(() => calculateIncomeTax({ taxableIncome: 1000, year: 2026, churchTaxRate: 0.1 as never })).toThrow(RangeError)
  })

  it('lists exactly the years the tariff supports', () => {
    expect(SUPPORTED_TAX_YEARS).toEqual([2022, 2023, 2024, 2025, 2026])
  })
})
