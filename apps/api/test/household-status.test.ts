import { expect, it } from 'vitest'
import { maritalStatusFor } from '../src/master-data/household.js'

it('respects master data, requires confirmed interview answers and never guesses a split status', () => {
  expect(maritalStatusFor(null, 'Verheiratet', false)).toBeUndefined()
  expect(maritalStatusFor(null, 'Verheiratet', true)).toBe('verheiratet')
  expect(maritalStatusFor('ledig', 'Verheiratet', true)).toBe('ledig')
  expect(maritalStatusFor(null, 'Geschieden oder getrennt', true)).toBeUndefined()
})
