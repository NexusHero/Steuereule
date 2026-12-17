import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { cappedRappenShare, sumChfAmounts, scaleCents, convertRappen, rappenFromChf, sumEuroAmounts, centsFromEuro, euroFromCents, floorShare, floorToUnit, roundHalfUp, roundToCents, shareHalfUp, type Cents } from './cents'

describe('cappedRappenShare', () => {
  it('respects fractional franc ceilings up to the last rappen', () => {
    expect(cappedRappenShare(rappenFromChf(19900), 450, 10000)).toBe(89550)
    expect(cappedRappenShare(rappenFromChf(19900.01), 450, 10000)).toBe(89550)
    expect(cappedRappenShare(rappenFromChf(0), 450, 10000)).toBe(0)
    for (const [base, numerator, denominator] of [[-1, 1, 1], [1, -1, 1], [1, 0.1, 1], [1, 1, 0], [1, 1, 0.1]] as const) {
      expect(() => cappedRappenShare(rappenFromChf(base), numerator, denominator)).toThrow(RangeError)
    }
  })
})

describe('roundToCents', () => {
  it('drops the float noise of a sum', () => {
    expect(roundToCents(0.1 + 0.2)).toBe(0.3)
    expect(roundToCents(-3847.0600000000004)).toBe(-3847.06)
  })
})

describe('centsFromEuro', () => {
  it('is the euro amount in whole cents, the noise of a difference rounded away', () => {
    expect(centsFromEuro(223.01 - 123.01)).toBe(10_000)
    expect(centsFromEuro(1234.56)).toBe(123_456)
    expect(centsFromEuro(-0.07)).toBe(-7)
  })

  it('gives 0, not -0, for a tiny negative amount', () => {
    expect(Object.is(centsFromEuro(-0.001), 0)).toBe(true)
  })

  it('rejects NaN and infinity', () => {
    expect(() => centsFromEuro(Number.NaN)).toThrow(RangeError)
    expect(() => centsFromEuro(Number.POSITIVE_INFINITY)).toThrow(RangeError)
    expect(() => centsFromEuro(Number.NEGATIVE_INFINITY)).toThrow(RangeError)
  })

  it('round-trips every amount with two decimals', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), (c) => {
        expect(centsFromEuro(euroFromCents(c as Cents))).toBe(c)
      }),
    )
  })
})

describe('floorToUnit', () => {
  const c = (v: number) => v as Cents

  it('rounds down to full 100 € and to whole euros', () => {
    expect(floorToUnit(c(9_999), 10_000)).toBe(0)
    expect(floorToUnit(c(10_000), 10_000)).toBe(10_000)
    expect(floorToUnit(c(1_638_792), 10_000)).toBe(1_630_000)
    expect(floorToUnit(c(12_399), 100)).toBe(12_300)
  })

  it('rounds a negative amount towards minus infinity', () => {
    expect(floorToUnit(c(-1), 100)).toBe(-100)
    expect(Object.is(floorToUnit(c(-0), 100), 0)).toBe(true)
  })

  it('agrees with integer division for every amount', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), fc.constantFrom(1, 100, 10_000), (v, unit) => {
        const floored = floorToUnit(c(v), unit)
        expect(floored % unit === 0).toBe(true)
        expect(floored <= v && v - floored < unit).toBe(true)
      }),
    )
  })

  it('rejects a unit that is not a positive whole number of cents', () => {
    expect(() => floorToUnit(c(1), 0)).toThrow(RangeError)
    expect(() => floorToUnit(c(1), -100)).toThrow(RangeError)
    expect(() => floorToUnit(c(1), 0.5)).toThrow(RangeError)
  })
})

describe('floorShare', () => {
  it('keeps the remainder when the intermediate product exceeds safe integer precision', () => {
    expect(floorShare(c(99_999_999), 100_000_001, 100_000_000, 1)).toBe(99_999_999)
    expect(floorShare(c(99_999_999), 100_000_001, 100_000_000, 100)).toBe(99_999_900)
    expect(floorShare(c(-99_999_999), 99_999_999, 100_000_000, 1)).toBe(-99_999_999)
    expect(floorShare(c(-100), 1, 1, 100)).toBe(-100)
    expect(() => floorShare(c(Number.MAX_SAFE_INTEGER), 2, 1, 1)).toThrow(RangeError)
  })

  const c = (v: number) => v as Cents

  it('takes a share in integer arithmetic and rounds it down to the unit', () => {
    // 3,5 % of 55.500 € = 1.942,50 € → 1.942 €; 0.035 × 55.500 as floats is 1.942,5000000000002.
    expect(floorShare(c(5_550_000), 35, 1_000, 100)).toBe(194_200)
    expect(floorShare(c(5_550_000), 35, 1_000, 1)).toBe(194_250)
    // A quarter of 16.399,99 € is 4.099,9975 € → 4.000 €, not 4.100 € as rounding to cents first would give.
    expect(floorShare(c(1_639_999), 1, 4, 10_000)).toBe(400_000)
  })

  it('rejects a share that is not a ratio of whole numbers', () => {
    expect(() => floorShare(c(100), 0.035, 1, 1)).toThrow(RangeError)
    expect(() => floorShare(c(100), 1, 0, 1)).toThrow(RangeError)
    expect(() => floorShare(c(100), -1, 4, 1)).toThrow(RangeError)
    expect(() => floorShare(c(100), 1, 4, 0)).toThrow(RangeError)
  })
})

describe('roundHalfUp', () => {
  const c = (v: number) => v as Cents

  it('rounds halves away from zero', () => {
    expect(roundHalfUp(c(150), 100)).toBe(200)
    expect(roundHalfUp(c(149), 100)).toBe(100)
    expect(roundHalfUp(c(-150), 100)).toBe(-200)
    expect(roundHalfUp(c(-149), 100)).toBe(-100)
    expect(roundHalfUp(c(5_000), 10_000)).toBe(10_000)
    expect(roundHalfUp(c(4_999), 10_000)).toBe(0)
  })

  it('gives 0, not -0', () => {
    expect(Object.is(roundHalfUp(c(-49), 100), 0)).toBe(true)
  })

  it('lands within half a unit of the amount', () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e12, max: 1e12 }), fc.constantFrom(100, 10_000), (v, unit) => {
        const rounded = roundHalfUp(c(v), unit)
        expect(rounded % unit === 0).toBe(true)
        expect(Math.abs(rounded - v) <= unit / 2).toBe(true)
      }),
    )
  })

  it('rejects a unit that is not a positive whole number of cents', () => {
    expect(() => roundHalfUp(c(1), 0)).toThrow(RangeError)
  })
})

describe('shareHalfUp', () => {
  const c = (v: number) => v as Cents
  it('a rate of an amount, rounded half up to the cent without float noise', () => {
    // 5.812,50 € × 1,8 % = 104,625 €: as floats 104,62499…, exactly the half cent that rounds up
    expect(shareHalfUp(c(581_250), 0.018)).toBe(10_463)
    // 5.812,50 € × 8,75 % = 508,59375 €
    expect(shareHalfUp(c(581_250), 0.0875)).toBe(50_859)
    expect(shareHalfUp(c(0), 0.093)).toBe(0)
  })

  it('rejects a negative amount, a rate outside 0..1 or one finer than a millionth', () => {
    expect(() => shareHalfUp(c(-1), 0.1)).toThrow(RangeError)
    expect(() => shareHalfUp(c(100), -0.1)).toThrow(RangeError)
    expect(() => shareHalfUp(c(100), 1.5)).toThrow(RangeError)
    expect(() => shareHalfUp(c(100), 0.000_000_1)).toThrow(RangeError)
  })
})

it('keeps German and Swiss minor units exact including half cents and non-terminating binary fractions', () => {
  expect(centsFromEuro(1.005)).toBe(101)
  expect(centsFromEuro(-1.005)).toBe(-101)
  expect(rappenFromChf(19.99)).toBe(1999)
  expect(convertRappen(rappenFromChf(10.1), 1.05)).toBe(1061)
  expect(convertRappen(rappenFromChf(100), 1.005, 100)).toBe(10100)
  expect(convertRappen(rappenFromChf(200), 1.065)).toBe(21300)
  expect(sumEuroAmounts(8350.37, 0.1, 0.2, -8350.37)).toBe(0.3)
  expect(sumEuroAmounts(223.01, -123.01)).toBe(100)
  expect(() => centsFromEuro(Number.MAX_SAFE_INTEGER)).toThrow(RangeError)
  expect(() => rappenFromChf(Infinity)).toThrow(RangeError)
})

it('adds rounded line items in rappen and scales cents with a single rounding', () => {
  expect(sumChfAmounts(1.005, -0.004, 0.1, 0.2)).toBe(1.31)
  expect(sumChfAmounts(10.03, -9.98)).toBe(0.05)
  expect(scaleCents(centsFromEuro(-0.01), 12, 8)).toBe(-2)
  expect(() => scaleCents(centsFromEuro(1), 12, 0)).toThrow()
  expect(() => scaleCents(centsFromEuro(1), 1.1, 12)).toThrow()
})
