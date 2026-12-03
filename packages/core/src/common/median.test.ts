import { describe, expect, it } from 'vitest'
import { median } from './median'

describe('median', () => {
  it('is the middle value of an odd count and the mean of the two middle ones of an even count', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([4, 1, 3, 2])).toBe(2.5)
  })
  it('is undefined for no values and does not reorder its input', () => {
    expect(median([])).toBeUndefined()
    const input = [3, 1, 2]
    median(input)
    expect(input).toEqual([3, 1, 2])
  })
})
