// The decimal type the generated Programmablaufplan runs on. The BMF writes the PAP for java.math.BigDecimal, so
// every case here is the value Java gives for the same call (Java SE 8 API, the class the BMF recommends). toString
// writes the value without trailing zeros: the PAP never reads a scale, only values, so the scale is not kept apart.
import { describe, expect, it } from 'vitest'
import { BigDecimal } from './big-decimal'

const d = (n: number) => BigDecimal.valueOf(n)

describe('BigDecimal — values', () => {
  it('valueOf reads a number through its shortest decimal form, like Java valueOf(double)', () => {
    expect(d(0.013).toString()).toBe('0.013')
    expect(d(0.0025).toString()).toBe('0.0025')
    expect(d(12348).toString()).toBe('12348')
    expect(d(-1.5).toString()).toBe('-1.5')
    expect(d(1e-7).toString()).toBe('0.0000001')
    expect(d(1.5e21).toString()).toBe('1500000000000000000000')
  })

  it('valueOf refuses what has no decimal value', () => {
    expect(() => d(Number.NaN)).toThrow(new RangeError('not a decimal value: NaN'))
    expect(() => d(Number.POSITIVE_INFINITY)).toThrow(new RangeError('not a decimal value: Infinity'))
  })

  it('has ZERO, ONE and TEN', () => {
    expect([BigDecimal.ZERO, BigDecimal.ONE, BigDecimal.TEN].map(String)).toEqual(['0', '1', '10'])
  })

  it('add, subtract and multiply are exact', () => {
    expect(d(0.1).add(d(0.2)).toString()).toBe('0.3')
    expect(d(0.3).subtract(d(0.1)).toString()).toBe('0.2')
    expect(d(5000).multiply(d(0.093)).toString()).toBe('465')
    expect(d(-2.5).multiply(d(0.4)).toString()).toBe('-1')
  })

  it('compareTo ignores the scale and returns -1, 0 or 1', () => {
    expect(d(1.5).compareTo(d(1.50))).toBe(0)
    expect(d(1).setScale(2, BigDecimal.ROUND_DOWN).compareTo(BigDecimal.ONE)).toBe(0)
    expect(d(-1).compareTo(BigDecimal.ZERO)).toBe(-1)
    expect(d(2).compareTo(d(1.999))).toBe(1)
  })

  it('longValue drops the fraction toward zero', () => {
    expect(d(12.99).longValue()).toBe(12)
    expect(d(-12.99).longValue()).toBe(-12)
  })
})

describe('BigDecimal — rounding (Java ROUND_UP away from zero, ROUND_DOWN toward zero)', () => {
  it('setScale', () => {
    expect(d(1.001).setScale(2, BigDecimal.ROUND_UP).toString()).toBe('1.01')
    expect(d(1.009).setScale(2, BigDecimal.ROUND_DOWN).toString()).toBe('1')
    expect(d(-1.001).setScale(2, BigDecimal.ROUND_UP).toString()).toBe('-1.01')
    expect(d(-1.009).setScale(0, BigDecimal.ROUND_DOWN).toString()).toBe('-1')
    expect(d(7).setScale(2, BigDecimal.ROUND_DOWN).toString()).toBe('7')
    // The same scale changes nothing, in either mode.
    expect(d(1.25).setScale(2, BigDecimal.ROUND_UP).toString()).toBe('1.25')
    // ROUND_UP away from zero for a negative divisor as well.
    expect(d(2).divide(d(-3), 0, BigDecimal.ROUND_UP).toString()).toBe('-1')
    expect(d(-2).divide(d(-3), 0, BigDecimal.ROUND_UP).toString()).toBe('1')
  })

  it('divide to a scale', () => {
    expect(d(2).divide(d(3), 2, BigDecimal.ROUND_DOWN).toString()).toBe('0.66')
    expect(d(2).divide(d(3), 2, BigDecimal.ROUND_UP).toString()).toBe('0.67')
    expect(d(-2).divide(d(3), 0, BigDecimal.ROUND_UP).toString()).toBe('-1')
    expect(d(593_400).divide(d(100), 2, BigDecimal.ROUND_DOWN).toString()).toBe('5934')
    expect(d(1).divide(d(0.004), 0, BigDecimal.ROUND_DOWN).toString()).toBe('250')
    // More decimals in the dividend than the scale asks for: the denominator takes the power of ten.
    expect(d(1.239).divide(d(1), 1, BigDecimal.ROUND_DOWN).toString()).toBe('1.2')
    expect(d(1.231).divide(d(1), 1, BigDecimal.ROUND_UP).toString()).toBe('1.3')
  })

  it('divide without a scale is exact, and throws where the quotient does not terminate, as Java does', () => {
    expect(d(1050).divide(d(12)).toString()).toBe('87.5')
    expect(d(2.9).divide(d(2)).divide(d(100)).toString()).toBe('0.0145')
    expect(d(3).divide(d(0.25)).toString()).toBe('12')
    expect(d(1).divide(d(40)).toString()).toBe('0.025')
    expect(() => d(1).divide(d(3))).toThrow(new RangeError('non-terminating decimal expansion; no exact representable decimal result'))
  })

  it('division by zero throws', () => {
    expect(() => d(1).divide(BigDecimal.ZERO)).toThrow(new RangeError('division by zero'))
    expect(() => d(1).divide(BigDecimal.ZERO, 2, BigDecimal.ROUND_DOWN)).toThrow(new RangeError('division by zero'))
  })

  it('a scale or rounding mode the PAP never uses is refused, not guessed', () => {
    expect(() => d(1).setScale(-1, BigDecimal.ROUND_DOWN)).toThrow(new RangeError('unsupported scale: -1'))
    expect(() => d(1).setScale(2, 4)).toThrow(new RangeError('unsupported rounding mode: 4'))
    expect(() => d(1).divide(d(3), 1.5, BigDecimal.ROUND_DOWN)).toThrow(new RangeError('unsupported scale: 1.5'))
    expect(() => d(1).divide(d(3), 2)).toThrow(new RangeError('unsupported rounding mode: undefined'))
  })

  it('toNumber gives the value as a JavaScript number', () => {
    expect(d(792.58).toNumber()).toBe(792.58)
    expect(d(-0.5).toNumber()).toBe(-0.5)
  })
})
