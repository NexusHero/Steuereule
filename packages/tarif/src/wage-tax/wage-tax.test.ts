// The public wage tax API: its input guards, and the rules of the statute it adds to the PAP (§ 39f EStG). The values
// to the cent are in wage-tax-reference.test.ts, against the BMF calculators.
import { describe, expect, it } from 'vitest'
import { calculateFactor, calculateWageTax, isWageTaxYear, WAGE_TAX_YEARS, type WageTaxInput } from './wage-tax'

const base: WageTaxInput = { year: 2026, taxClass: 1, gross: 4000, healthAdditionalRate: 2.9 }

describe('calculateWageTax — guards', () => {
  it('offers the years with a BMF pseudocode only', () => {
    expect(WAGE_TAX_YEARS).toEqual([2025, 2026])
    expect(isWageTaxYear(2024)).toBe(false)
    expect(() => calculateWageTax({ ...base, year: 2024 as 2026 })).toThrow(new RangeError('No wage tax for 2024. Supported: 2025, 2026'))
  })

  it('refuses a tax class outside I to VI', () => {
    expect(() => calculateWageTax({ ...base, taxClass: 7 as 1 })).toThrow(new RangeError('taxClass must be 1 to 6'))
    expect(() => calculateWageTax({ ...base, taxClass: 0 as 1 })).toThrow(RangeError)
  })

  it('a factor goes with class IV only, below 1, with at most three decimals (§ 39f Abs. 1 Satz 1 und 2 EStG)', () => {
    expect(() => calculateWageTax({ ...base, taxClass: 3, factor: 0.9 })).toThrow(/class IV/)
    expect(() => calculateWageTax({ ...base, taxClass: 4, factor: 1 })).toThrow(/below 1/)
    expect(() => calculateWageTax({ ...base, taxClass: 4, factor: 0 })).toThrow(/below 1/)
    expect(() => calculateWageTax({ ...base, taxClass: 4, factor: 0.9365 })).toThrow(/three decimals/)
    expect(() => calculateWageTax({ ...base, taxClass: 4, factor: Number.NaN })).toThrow(RangeError)
  })

  it('refuses a negative, non-finite or sub-cent wage', () => {
    expect(() => calculateWageTax({ ...base, gross: -1 })).toThrow(new RangeError('gross must be a finite amount ≥ 0'))
    expect(() => calculateWageTax({ ...base, gross: Number.POSITIVE_INFINITY })).toThrow(RangeError)
    expect(() => calculateWageTax({ ...base, gross: 1000.005 })).toThrow(new RangeError('gross has more than 2 decimals'))
    // Two decimals are cents: taken.
    expect(calculateWageTax({ ...base, gross: 1000.55 }).wageTax).toBeGreaterThanOrEqual(0)
  })

  it('child allowances in steps of 0,5 and only in classes I to IV (§ 38b Abs. 2 EStG)', () => {
    expect(() => calculateWageTax({ ...base, childAllowances: 0.3 })).toThrow(new RangeError('childAllowances must be a multiple of 0.5'))
    expect(() => calculateWageTax({ ...base, childAllowances: -1 })).toThrow(RangeError)
    expect(() => calculateWageTax({ ...base, taxClass: 5, childAllowances: 1 })).toThrow(/I to IV/)
    expect(calculateWageTax({ ...base, taxClass: 4, childAllowances: 1.5 }).wageTax).toBeGreaterThan(0)
  })

  it('refuses another church tax rate, a negative additional contribution and an unknown care discount', () => {
    expect(() => calculateWageTax({ ...base, churchTaxRate: 0.1 as 0.09 })).toThrow(new RangeError('churchTaxRate must be 0, 0.08 or 0.09'))
    expect(() => calculateWageTax({ ...base, healthAdditionalRate: -0.5 })).toThrow(new RangeError('healthAdditionalRate must be a finite amount ≥ 0'))
    expect(() => calculateWageTax({ ...base, care: { childDiscounts: 5 as 4 } })).toThrow(new RangeError('care.childDiscounts must be 0 to 4'))
  })
})

describe('calculateWageTax — what the PAP is given', () => {
  it('no wage, no tax', () => {
    expect(calculateWageTax({ ...base, gross: 0 })).toEqual({ wageTax: 0, solidaritySurcharge: 0, churchTaxBase: 0, churchTax: 0 })
  })

  it('a factor lowers the class IV tax, and plain class IV is the tax without one', () => {
    const plain = calculateWageTax({ ...base, taxClass: 4, gross: 5000 })
    const withFactor = calculateWageTax({ ...base, taxClass: 4, gross: 5000, factor: 0.9 })
    expect(withFactor.wageTax).toBeLessThan(plain.wageTax)
    expect(calculateWageTax({ ...base, taxClass: 1, gross: 5000 }).wageTax).toBe(plain.wageTax)
  })

  it('church tax is the rate on the base, and only with a rate', () => {
    const r = calculateWageTax({ ...base, gross: 5000, churchTaxRate: 0.09 })
    expect(r.churchTax).toBe(Math.floor(r.churchTaxBase * 9) / 100)
    // Without a church the PAP forms no base at all (R = 0).
    expect(calculateWageTax({ ...base, gross: 5000 })).toMatchObject({ churchTaxBase: 0, churchTax: 0 })
    expect(r.churchTaxBase).toBeGreaterThan(0)
  })

  it('a year as the pay period is the wage and tax of the year', () => {
    const year = calculateWageTax({ ...base, gross: 48_000, period: 'year' })
    const month = calculateWageTax({ ...base, gross: 4000 })
    // Twelve months withhold the annual tax up to the cents each month drops.
    expect(Math.abs(year.wageTax - 12 * month.wageTax)).toBeLessThan(12 * 0.01 + 1)
  })
})

describe('calculateFactor — § 39f EStG', () => {
  const partner = (annualGross: number) => ({ annualGross, healthAdditionalRate: 2.9 })

  it('the factor is Y : X cut after three decimals, never rounded up (§ 39f Abs. 1 Satz 2)', () => {
    const r = calculateFactor({ year: 2026, partnerA: partner(60_000), partnerB: partner(25_000) })
    expect(r.factor).toBe(Math.floor((r.expectedIncomeTax / r.wageTaxClassIV) * 1000) / 1000)
    expect(r.factor).toBeLessThan(1)
  })

  it('equal wages give no factor below 1: the Finanzamt forms none (§ 39f Abs. 1 Satz 1)', () => {
    const r = calculateFactor({ year: 2026, partnerA: partner(40_000), partnerB: partner(40_000) })
    expect(r.factor).toBeNull()
  })

  it('the care insurance of each partner goes into the zu versteuernde Jahresbetrag', () => {
    const plain = calculateFactor({ year: 2026, partnerA: partner(60_000), partnerB: partner(25_000) })
    const childless = calculateFactor({ year: 2026, partnerA: { ...partner(60_000), care: { childlessSurcharge: true } }, partnerB: partner(25_000) })
    expect(childless.wageTaxClassIV).toBeLessThan(plain.wageTaxClassIV)
  })

  it('no wage tax in class IV at all: no factor', () => {
    expect(calculateFactor({ year: 2026, partnerA: partner(0), partnerB: partner(0) })).toEqual({ expectedIncomeTax: 0, wageTaxClassIV: 0, factor: null })
  })
})
