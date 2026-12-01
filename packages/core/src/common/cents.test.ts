import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { centsFromEuro, euroFromCents, floorToUnit, roundHalfUp, roundToCents, type Cents } from './cents'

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
