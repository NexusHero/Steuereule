import { describe, expect, it } from 'vitest'
import { isLongHeroMiddle } from './CockpitScreen.styles'

describe('the approximate refund beside the details symbol', () => {
  it('steps down on a phone from five digits on, never on a wide screen', () => {
    expect(isLongHeroMiddle('ca. 1.234 €', 's')).toBe(false)
    expect(isLongHeroMiddle('ca. 12.345 €', 's')).toBe(true)
    expect(isLongHeroMiddle('ca. 12.345 €', 'm')).toBe(false)
  })
})
