import { describe, expect, it } from 'vitest'
import {
  commuteDaysByWay,
  commuterAllowanceByWay,
  weekdaysInPeriod,
  calculateWorkdays,
  isLeapYear,
  calendarDaysInYear,
  commuterAllowance,
  weekdaysInYear,
  type WorkdaysInput,
} from './workdays'

const MO_FR: WorkdaysInput = {
  year: 2026,
  workdays: [1, 2, 3, 4, 5],
  vacationDays: 30,
  sickDays: 5,
  homeOfficeDays: 40,
}

describe('calendar arithmetic (the deterministic "Kalenderlogik statt Freitext" part)', () => {
  it('leap-year detection', () => {
    expect(isLeapYear(2024)).toBe(true)
    expect(isLeapYear(2026)).toBe(false)
    expect(isLeapYear(2000)).toBe(true) // century, divisible by 400
    expect(isLeapYear(1900)).toBe(false) // century, not divisible by 400
  })

  it('a common year has 365 days, a leap year 366', () => {
    expect(calendarDaysInYear(2026)).toBe(365)
    expect(calendarDaysInYear(2024)).toBe(366)
  })

  it('2026 has 261 weekdays (Mon–Fri)', () => {
    // 2026-01-01 is a Thursday; 52 full weeks + extras leave 261 weekdays.
    expect(weekdaysInYear(2026, [1, 2, 3, 4, 5])).toBe(261)
  })

  it('a single weekday repeats either 52 or 53 times', () => {
    for (let year = 2024; year <= 2027; year++) {
      for (const tag of [1, 2, 3, 4, 5, 6, 7] as const) {
        const n = weekdaysInYear(year, [tag])
        expect(n).toBeGreaterThanOrEqual(52)
        expect(n).toBeLessThanOrEqual(53)
      }
    }
  })
})

describe('honest boundary: gesetzliche Feiertage are NOT subtracted (deferred)', () => {
  it('counts Neujahr 2026 (Thursday, a gesetzlicher Feiertag) as a regular weekday', () => {
    // 2026-01-01 is both a Thursday and Neujahr — a DE-wide gesetzlicher Feiertag. This slice does
    // NOT subtract Feiertage (the Feiertagskalender is a later slice), so Thursday appears 53 times
    // in 2026, the holiday NOT carved out. This is the honest boundary the header documents:
    // `werktage`/`pendlertage` are "vor Feiertagen", an upper bound.
    expect(weekdaysInYear(2026, [4])).toBe(53)
  })

  it('does NOT reduce a Mon–Fri year by its work-day holidays', () => {
    // 261 weekdays still include the work-day Feiertage (e.g. Neujahr on Thu, Tag der Arbeit on Fri,
    // 1. Weihnachtstag on Fri) — the raw count is NOT corrected down. Proof of the boundary, not a
    // green lie: a true "Arbeitstage" figure would be lower by those holidays.
    expect(weekdaysInYear(2026, [1, 2, 3, 4, 5])).toBe(261)
  })
})

describe('berechneWerktage', () => {
  it('computes werktage and pendlertage from the calendar (vor Feiertagen)', () => {
    // 261 weekdays − 30 Urlaub − 5 krank = 226 werktage; − 40 Homeoffice = 186 pendlertage.
    expect(calculateWorkdays(MO_FR)).toEqual({
      kind: 'bestimmt',
      weekdays: 261,
      workdays: 226,
      commuteDays: 186,
    })
  })

  it('more vacation+sick days than weekdays is a widerspruch, never clamped', () => {
    const data: WorkdaysInput = { ...MO_FR, vacationDays: 200, sickDays: 100 }
    const r = calculateWorkdays(data)
    expect(r).toEqual({
      kind: 'widerspruch',
      conflict: { kind: 'urlaub-krank-uebersteigt-wochentage', weekdays: 261, vacationDays: 200, sickDays: 100 },
    })
  })

  it('more home-office days than werktage is a widerspruch', () => {
    const data: WorkdaysInput = { ...MO_FR, vacationDays: 0, sickDays: 0, homeOfficeDays: 999 }
    const r = calculateWorkdays(data)
    expect(r).toEqual({
      kind: 'widerspruch',
      conflict: { kind: 'homeoffice-uebersteigt-werktage', workdays: 261, homeOfficeDays: 999 },
    })
  })

  it('rejects an empty weekday pattern', () => {
    expect(() => calculateWorkdays({ ...MO_FR, workdays: [] })).toThrow(RangeError)
  })

  it('rejects an out-of-range year', () => {
    expect(() => calculateWorkdays({ ...MO_FR, year: 1900 })).toThrow(RangeError)
  })
})

describe('pendlerpauschale (Entfernungspauschale, § 9 Abs. 1 Nr. 4 EStG)', () => {
  it('2025: 0,30 € for each of the first 20 km', () => {
    const amount = commuterAllowance({ oneWayKm: 15, days: 206, year: 2025, withCar: true })

    expect(amount).toBe(927)
  })

  it('2025: 0,38 € from the 21st km on', () => {
    const amount = commuterAllowance({ oneWayKm: 30, days: 206, year: 2025, withCar: true })

    expect(amount).toBe(2019)
  })

  it('2021, before the tax parameters begin: 0,30 € for the first 20 km, 0,35 € from the 21st', () => {
    // § 9 Abs. 1 Satz 3 Nr. 4 Satz 8 Buchst. a EStG (version for 2021): 200 days × (20 km × 0,30 € + 10 km × 0,35 €) = 200 × 9,50 € = 1.900 €.
    expect(commuterAllowance({ oneWayKm: 30, days: 200, year: 2021, withCar: true })).toBe(1900)
    // Satz 2: without a car at most 4.500 €; 220 days × (20 × 0,30 € + 80 × 0,35 €) = 220 × 34 € = 7.480 € → 4.500 €.
    expect(commuterAllowance({ oneWayKm: 100, days: 220, year: 2021, withCar: false })).toBe(4500)
    // No rates for 2020: the 0,35 € began in 2021.
    expect(() => commuterAllowance({ oneWayKm: 30, days: 200, year: 2020, withCar: true })).toThrow(RangeError)
  })

  it('2026: 0,38 € from the first km', () => {
    const amount = commuterAllowance({ oneWayKm: 30, days: 206, year: 2026, withCar: true })

    expect(amount).toBe(2349)
  })

  it('counts only full kilometres, as the form asks', () => {
    const amount = commuterAllowance({ oneWayKm: 15.9, days: 100, year: 2025, withCar: true })

    expect(amount).toBe(450)
  })

  it('caps at 4.500 € without an own car', () => {
    const amount = commuterAllowance({ oneWayKm: 100, days: 220, year: 2025, withCar: false })

    expect(amount).toBe(4500)
  })

  it('does not cap with an own car', () => {
    const amount = commuterAllowance({ oneWayKm: 100, days: 220, year: 2025, withCar: true })

    expect(amount).toBe(8008)
  })

  it('rejects impossible inputs', () => {
    expect(() => commuterAllowance({ oneWayKm: -1, days: 10, year: 2025, withCar: true })).toThrow(RangeError)
    expect(() => commuterAllowance({ oneWayKm: 10, days: -1, year: 2025, withCar: true })).toThrow(RangeError)
    expect(() => commuterAllowance({ oneWayKm: 10, days: 10, year: 2019, withCar: true })).toThrow(RangeError)
  })
})

describe('calculateWorkdays with public holidays (F4)', () => {
  it('subtracts the confirmed holidays from the working days', () => {
    const without = calculateWorkdays({ year: 2025, workdays: [1, 2, 3, 4, 5], vacationDays: 30, sickDays: 4, homeOfficeDays: 0 })
    const withValue = calculateWorkdays({ year: 2025, workdays: [1, 2, 3, 4, 5], vacationDays: 30, sickDays: 4, homeOfficeDays: 0, publicHolidays: 11 })
    if (without.kind !== 'bestimmt' || withValue.kind !== 'bestimmt') throw new Error('expected a result')
    expect(withValue.commuteDays).toBe(without.commuteDays - 11)
  })
})

describe('commute days by way to work (ADR-0079)', () => {
  const week = [1, 2, 3, 4, 5] as const
  it('counts the weekdays of a period', () => {
    // November and December 2024: 21 + 22 Monday–Friday days.
    expect(weekdaysInPeriod(2024, [...week], '01.11.2024', '31.12.2024')).toBe(43)
    expect(weekdaysInPeriod(2024, [...week], null, null)).toBe(weekdaysInYear(2024, [...week]))
  })

  it('keeps all days for a single way without dates', () => {
    expect(commuteDaysByWay(2024, [...week], 200, [{ from: null, to: null }])).toEqual([200])
  })

  it('shares the days by the weekdays each way lasted', () => {
    const [first, second] = commuteDaysByWay(2024, [...week], 220, [
      { from: null, to: '31.10.2024' },
      { from: '01.11.2024', to: null },
    ])
    expect(first! + second!).toBe(220)
    expect(second).toBe(36)
  })

  it('gives each way its own allowance', () => {
    const ways = commuterAllowanceByWay(2024, [...week], 220, [
      { oneWayKm: 10, withCar: true, from: '01.01.2024', to: '31.10.2024' },
      { oneWayKm: 50, withCar: true, from: '01.11.2024', to: '31.12.2024' },
    ])
    expect(ways[1]).toEqual({ days: 36, allowance: commuterAllowance({ oneWayKm: 50, days: 36, year: 2024, withCar: true }) })
  })
})
