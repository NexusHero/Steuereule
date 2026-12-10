import { describe, expect, it } from 'vitest'
import { isLongHeroMiddle } from './CockpitScreen.styles'
import { detailsProgress } from './MasterDataBadge'

describe('the approximate refund beside the details symbol', () => {
  it('steps down on a phone from four digits on, never on a wide screen', () => {
    expect(isLongHeroMiddle('ca. 600 €', 's')).toBe(false)
    expect(isLongHeroMiddle('ca. 1.234 €', 's')).toBe(true)
    expect(isLongHeroMiddle('ca. 12.345 €', 'm')).toBe(false)
  })
})

describe('the ring around the details symbol', () => {
  it('fills with the share of the needed details that is there', () => {
    expect(detailsProgress(3, 9)).toBeCloseTo(6 / 9)
    expect(detailsProgress(0, 9)).toBe(1)
    expect(detailsProgress(9, 9)).toBe(0)
  })

  it('shows no progress while a number is not known, and never leaves 0 to 1', () => {
    expect(detailsProgress(null, 9)).toBeNull()
    expect(detailsProgress(3, null)).toBeNull()
    expect(detailsProgress(3, 0)).toBeNull()
    expect(detailsProgress(12, 9)).toBe(0)
  })
})
