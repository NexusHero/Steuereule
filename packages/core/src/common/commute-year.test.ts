import { expect, it } from 'vitest'
import { effectivePublicHolidays, publicHolidays } from './public-holidays'
import { commuteDaysByWay } from './workdays'

it('counts only holidays at the active workplace and respects a manual correction', () => {
  const inputs = { workdays: [1, 2, 3, 4, 5, 6, 7], periodTo: '31.10.2024', secondFrom: '01.11.2024', publicHolidayRegion: 'BW', secondPublicHolidayRegion: 'ZH' } as const
  const expected = publicHolidays(2024, 'BW').filter(d => d < '2024-11-01').length + publicHolidays(2024, 'ZH').filter(d => d >= '2024-11-01').length
  expect(effectivePublicHolidays(2024, inputs)).toBe(expected)
  expect(effectivePublicHolidays(2024, { ...inputs, publicHolidays: 0 })).toBe(0)
})

it('does not allocate days that have already been counted on the first route', () => {
  expect(commuteDaysByWay(2025, [1,2,3,4,5], 140, [{ from: null, to: '30.06.2025', days: 110 }, { from: '01.07.2025', to: null }])).toEqual([110, 30])
})
