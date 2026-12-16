import { describe, expect, it } from 'vitest'
import { calculateFactor, calculateFactorFromCents, calculateWageTax, calculateWageTaxInCents } from './wage-tax'

describe('the integer input of the payroll program', () => {
  it.each([2025, 2026] as const)('uses the PAP cents directly for every class in %i', year => {
    for (const taxClass of [1, 2, 3, 4, 5, 6] as const) {
      for (const period of ['month', 'year'] as const) {
        const input = { year, period, taxClass, healthAdditionalRate: 2.9, churchTaxRate: 0.09 as const }
        for (const grossCent of [0, 1, 500001, 999999, 9876543]) {
          const prior = calculateWageTax({ ...input, gross: grossCent / 100 })
          const amounts = calculateWageTaxInCents({ ...input, grossCent })
          expect(amounts).toEqual({
            wageTaxCent: Math.round(prior.wageTax * 100),
            solidaritySurchargeCent: Math.round(prior.solidaritySurcharge * 100),
            churchTaxBaseCent: Math.round(prior.churchTaxBase * 100),
            churchTaxCent: Math.round(prior.churchTax * 100),
          })
        }
      }
    }
  })

  it('uses the original whole-euro X and Y in the factor for two annual cent wages', () => {
    const options = { healthAdditionalRate: 2.9, care: { childlessSurcharge: true } }
    const cents = { year: 2026 as const, partnerA: { ...options, annualGrossCent: 6000001 }, partnerB: { ...options, annualGrossCent: 2500029 } }
    expect(calculateFactorFromCents(cents)).toEqual(calculateFactor({
      year: 2026, partnerA: { ...options, annualGross: 60000.01 }, partnerB: { ...options, annualGross: 25000.29 },
    }))
    expect(() => calculateFactorFromCents({ ...cents, partnerB: { ...options, annualGrossCent: 200.01 } })).toThrow(RangeError)
  })

  it.each([-1, 0.01, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity])('rejects invalid cent input %d', grossCent => {
    expect(() => calculateWageTaxInCents({ year: 2026, taxClass: 4, healthAdditionalRate: 2.9, grossCent })).toThrow(RangeError)
  })
})
