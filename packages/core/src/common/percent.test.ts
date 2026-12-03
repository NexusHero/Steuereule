import { describe, expect, it } from 'vitest'
import { fromBasisPoints, toBasisPoints, toPercent } from './percent'

describe('percent', () => {
  it('rounds a fraction to two decimals of a percent', () => {
    expect(toPercent(0.182745)).toBe(18.27)
    expect(toPercent(-0.0001)).toBe(-0.01)
  })
  it('goes through whole hundredths of a percent without float noise', () => {
    expect(fromBasisPoints(toBasisPoints(0.1827))).toBe(18.27)
    expect(toBasisPoints(0.07) + toBasisPoints(0.01)).toBe(toBasisPoints(0.08))
  })
})
