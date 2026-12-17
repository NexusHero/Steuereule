import { describe, expect, it } from 'vitest'
import { calculateWorkdays, commuteCalendarByWay, validCommutePeriods } from './workdays'
import { effectivePublicHolidays } from './public-holidays'

const base = { workdays: [1, 2, 3, 4, 5] as const, vacationDays: 30, sickDays: 0, homeOfficeDays: 0, publicHolidays: 10 }
const gap = { ...base, periodTo: '31.03.2025', secondFrom: '01.10.2025' }

describe('one calendar per way to work', () => {
  it.each([
    [null, null, false], ['30.06.2025', null, false], [null, '01.07.2025', false],
    ['30.06.2025', '30.06.2025', false], ['01.07.2025', '30.06.2025', false],
    ['30.06.2025', '01.07.2025', true],
  ] as const)('checks the inclusive ends %s and %s even with missing dates', (periodTo, secondFrom, valid) => {
    const input = { ...base, periodTo, secondFrom, secondOneWayKm: 12 }
    expect(validCommutePeriods(2025, input)).toBe(valid)
    expect(commuteCalendarByWay(2025, input) !== null).toBe(valid)
  })

  it('excludes the gap, splits holidays and absences once and respects stated trips', () => {
    expect(commuteCalendarByWay(2025, gap)).toEqual([
      { weekdays: 64, holidays: 5, daysOff: 15, commuteDays: 44 },
      { weekdays: 66, holidays: 5, daysOff: 15, commuteDays: 46 },
    ])
    for (const travelDays of [0, 20, 49, 62]) {
      const routes = commuteCalendarByWay(2025, { ...gap, travelDays })!
      expect(routes[0]?.commuteDays).toBe(travelDays)
      for (const r of routes) expect(r.commuteDays + r.daysOff + r.holidays).toBeLessThanOrEqual(r.weekdays)
      expect(routes.reduce((n, r) => n + r.daysOff, 0)).toBe(30)
    }
    expect(commuteCalendarByWay(2025, { ...gap, travelDays: 62, secondTravelDays: 42 })).toBeNull()
  })

  it('uses the same interval for holidays and weekdays on a single dated way', () => {
    const input = { ...base, vacationDays: 15, publicHolidays: undefined, publicHolidayRegion: 'BW', periodFrom: '01.07.2025' }
    const result = calculateWorkdays({ ...input, year: 2025, publicHolidays: effectivePublicHolidays(2025, input) })
    expect(result).toMatchObject({ weekdays: 132, commuteDays: 114 })
    expect(commuteCalendarByWay(2025, input)).toEqual([{ weekdays: 132, holidays: 3, daysOff: 15, commuteDays: 114 }])
  })
})

it.each([[true, 91], [false, 91]] as const)('uses the workplace answer %s for declared and derived journeys', (otherWorkplaceAvailable, expected) => {
  const input = { ...base, vacationDays: 60, homeOfficeDays: 100, otherWorkplaceAvailable }
  expect(calculateWorkdays({ ...input, year: 2025 })).toMatchObject({ workdays: 191, commuteDays: expected })
  expect(commuteCalendarByWay(2025, input)?.[0]?.commuteDays).toBe(expected)
  const stated = commuteCalendarByWay(2025, { ...input, travelDays: 180 })
  if (otherWorkplaceAvailable) expect(stated).toBeNull()
  else expect(stated?.[0]).toMatchObject({ commuteDays: 180, daysOff: 60 })
  expect(calculateWorkdays({ ...input, year: 2022 })).toMatchObject({ commuteDays: 90 })
})

it.each([true, false])('keeps the annual home office bound with workplace %s even with stated trips', otherWorkplaceAvailable => {
  const input = { ...base, vacationDays: 60, homeOfficeDays: 300, otherWorkplaceAvailable, travelDays: 10 }
  expect(calculateWorkdays({ ...input, year: 2025 })).toMatchObject({ kind: 'widerspruch', conflict: { workdays: 191 } })
  expect(commuteCalendarByWay(2025, input)).toBeNull()
})

it('allows home work before the commute starts but only counts journeys in the actual period', () => {
  const input = { ...base, periodFrom: '01.07.2025', vacationDays: 15, publicHolidays: 3, homeOfficeDays: 120, otherWorkplaceAvailable: true }
  expect(calculateWorkdays({ ...input, year: 2025 })).toMatchObject({ kind: 'bestimmt', commuteDays: 0 })
  expect(commuteCalendarByWay(2025, input)?.[0]?.commuteDays).toBe(0)
  expect(commuteCalendarByWay(2025, { ...input, travelDays: 114 })?.[0]?.commuteDays).toBe(114)
  expect(commuteCalendarByWay(2025, { ...input, travelDays: 115 })).toBeNull()
  expect(commuteCalendarByWay(2025, { ...input, travelDays: 114, homeOfficeDays: 130 })).toBeNull()
})
