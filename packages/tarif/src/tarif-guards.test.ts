// The input guards of the tariff functions: mutation testing showed that removing any of them went unnoticed.
// A guard that is missing lets NaN or a negative amount through into a tax figure.
import { describe, expect, it } from 'vitest'
import { zoneBoundaries, soliExemptionLimits, capitalFlatTax, incomeTax, churchTaxAmount, progressionClauseTax, solidaritySurcharge, solidaritySurchargeInCents, splittingTariff } from './tarif'

describe('incomeTax', () => {
  it('names what is wrong with the input', () => {
    expect(() => incomeTax(Number.NaN, 2025)).toThrow('taxableIncome must be a finite number')
    expect(() => incomeTax(-1, 2025)).toThrow('taxableIncome must not be negative')
    expect(() => incomeTax(50_000, 2021)).toThrow('Unsupported tax year for §32a EStG: 2021')
  })
})

describe('splittingTariff', () => {
  // Halving would hide it: (10.000 − 1) / 2 is positive, so only the guard catches the negative spouse.
  it('refuses a negative zvE of one spouse even when the joint half is positive', () => {
    expect(() => splittingTariff(10_000, -1, 2025)).toThrow('taxableIncome must not be negative')
    expect(() => splittingTariff(-1, 10_000, 2025)).toThrow('taxableIncome must not be negative')
  })

  it.each([
    [Number.NaN, 0],
    [0, Number.POSITIVE_INFINITY],
  ])('refuses a zvE that is not finite (%s, %s)', (a, b) => {
    expect(() => splittingTariff(a, b, 2025)).toThrow('taxableIncome must be a finite number')
  })
  it.each([
    [-1, 0],
    [0, -1],
  ])('refuses a negative zvE of either spouse (%s, %s)', (a, b) => {
    expect(() => splittingTariff(a, b, 2025)).toThrow('taxableIncome must not be negative')
  })
  it('refuses a year without a tariff', () => {
    expect(() => splittingTariff(50_000, 0, 2021)).toThrow('Unsupported tax year for §32a EStG: 2021')
  })
})

describe('solidaritySurcharge (euros)', () => {
  it.each([
    [Number.NaN, 1],
    [1, Number.NaN],
  ])('refuses a basis or limit that is not finite (%s, %s)', (basis, limit) => {
    expect(() => solidaritySurcharge(basis, limit)).toThrow('assessmentBasis and exemptionLimit must be finite numbers')
  })
  it.each([
    [-1, 1],
    [1, -1],
  ])('refuses a negative basis or limit (%s, %s)', (basis, limit) => {
    expect(() => solidaritySurcharge(basis, limit)).toThrow('assessmentBasis and exemptionLimit must not be negative')
  })
})

describe('an exemption limit of 0 is valid', () => {
  it('then the Soli is 5,5 % from the first euro', () => {
    expect(solidaritySurcharge(1_000, 0)).toBe(55)
    expect(solidaritySurchargeInCents(1_000, 0)).toBe(5_500)
  })
})

describe('solidaritySurchargeInCents', () => {
  it.each([
    [Number.NaN, 1],
    [1, Number.NaN],
    [-1, 1],
    [1, -1],
  ])('refuses a basis or limit that is not a non-negative finite number (%s, %s)', (basis, limit) => {
    expect(() => solidaritySurchargeInCents(basis, limit)).toThrow('assessmentBasis and exemptionLimit must be non-negative finite numbers')
  })
})

describe('churchTaxAmount', () => {
  it.each([Number.NaN, -1])('refuses an income tax that is not a non-negative finite number (%s)', (tax) => {
    expect(() => churchTaxAmount(tax, 0.09)).toThrow('incomeTaxAmount must be a non-negative finite number')
  })
  it('refuses a rate that is not 0, 8 or 9 %', () => {
    expect(() => churchTaxAmount(1_000, 0.07 as never)).toThrow('church tax rate must be one of 0, 0.08, 0.09')
  })
})

describe('capitalFlatTax', () => {
  it('is 0 for income that is not a positive finite number', () => {
    expect(capitalFlatTax(Number.NaN, 2025)).toBe(0)
    expect(capitalFlatTax(-100, 2025)).toBe(0)
    expect(capitalFlatTax(1_000, 2025)).toBe(250)
  })
})

describe('progressionClauseTax', () => {
  it('refuses an amount that is not a finite number; a negative amount is a repayment (negativer Progressionsvorbehalt)', () => {
    expect(() => progressionClauseTax(50_000, Number.NaN, 2025)).toThrow('exemptIncome must be a finite number')
    expect(() => progressionClauseTax(50_000, Number.POSITIVE_INFINITY, 2025)).toThrow('exemptIncome must be a finite number')
    expect(() => progressionClauseTax(50_000, -1, 2025)).not.toThrow()
  })
})

it('rejects unsupported years even when the progression calculation has no positive base', () => {
  expect(() => progressionClauseTax(0, 100, 1900)).toThrow(RangeError)
  expect(() => progressionClauseTax(500, -600, 1900, true)).toThrow(RangeError)
})

it.each([1900, 2021, 2025.5, Number.NaN])('all public year calculations refuse %s before returning a value', year => {
  expect(() => capitalFlatTax(0, year)).toThrow(RangeError)
  expect(() => capitalFlatTax(1000, year)).toThrow(RangeError)
  expect(() => incomeTax(0, year)).toThrow(RangeError)
  expect(() => splittingTariff(0, 0, year)).toThrow(RangeError)
  expect(() => progressionClauseTax(0, 0, year)).toThrow(RangeError)
  expect(() => soliExemptionLimits(year)).toThrow(RangeError)
  expect(() => zoneBoundaries(year)).toThrow(RangeError)
})
