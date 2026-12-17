import { expect, it } from 'vitest'
import { parseNum } from '../src/advisor/advisor-shared.js'

it('keeps cents in advisor facts and rejects partial numbers', () => {
  expect(parseNum('8350.37')).toBe(8350.37)
  for (const input of ['123EUR', ' ', 'unklar', 'Infinity', null]) expect(parseNum(input)).toBeNull()
})
