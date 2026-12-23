import { centsFromEuro } from './cents'
import { effectivePublicHolidays, type IsoWeekday } from './public-holidays'
export type { IsoWeekday } from './public-holidays'
export const ISO_WEEKDAYS: readonly IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7]

import { isSupportedIncomeTaxYear } from '../math/tarif'
import { appliesFrom, getTaxYearParameters } from '../math/tax-parameters'

export interface WorkdaysInput extends CommutePeriods {
  readonly year: number
  readonly workdays: readonly IsoWeekday[]
  readonly vacationDays: number
  readonly sickDays: number
  readonly homeOfficeDays: number
  /** Public holidays on working days (public-holidays.ts suggests them; the user confirms). */
  readonly publicHolidays?: number
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function calendarDaysInYear(year: number): number {
  return isLeapYear(year) ? 366 : 365
}

function isoWeekdayAt(year: number, dayIndex0: number): IsoWeekday {
  const utcDay = new Date(Date.UTC(year, 0, 1 + dayIndex0)).getUTCDay()
  return (utcDay === 0 ? 7 : utcDay) as IsoWeekday
}

/** The calendar years a workday count accepts: a guard against typos, not a tax rule. */
const FIRST_CALENDAR_YEAR = 2000
const LAST_CALENDAR_YEAR = 2100

function validateWorkdaysInput(input: WorkdaysInput): void {
  const { year, workdays, vacationDays: vacation, sickDays: sick, homeOfficeDays: homeOffice } = input

  if (!Number.isInteger(year) || year < FIRST_CALENDAR_YEAR || year > LAST_CALENDAR_YEAR) {
    throw new RangeError('year must be an integer calendar year between 2000 and 2100')
  }
  if (workdays.length === 0) {
    throw new RangeError('workdays must name at least one weekday')
  }
  for (const day of workdays) {
    if (!ISO_WEEKDAYS.includes(day)) throw new RangeError(`"${day}" is not an ISO weekday (1-7)`)
  }
  for (const [name, n] of [
    ['vacationDays', vacation],
    ['sickDays', sick],
    ['homeOfficeDays', homeOffice],
  ] as const) {
    if (!Number.isInteger(n) || n < 0) throw new RangeError(`${name} must be a non-negative integer`)
  }
}

export function weekdaysInYear(year: number, workdays: readonly IsoWeekday[]): number {
  const set = new Set(workdays)
  let count = 0
  for (let d = 0; d < calendarDaysInYear(year); d++) {
    if (set.has(isoWeekdayAt(year, d))) count++
  }
  return count
}

export type WorkdaysConflict =
  | { readonly kind: 'urlaub-krank-uebersteigt-wochentage'; readonly weekdays: number; readonly vacationDays: number; readonly sickDays: number }
  | { readonly kind: 'homeoffice-uebersteigt-werktage'; readonly workdays: number; readonly homeOfficeDays: number }
export type WorkdaysResult =
  | {
      readonly kind: 'bestimmt'
      readonly weekdays: number
      readonly workdays: number
      readonly commuteDays: number
    }
  | { readonly kind: 'widerspruch'; readonly conflict: WorkdaysConflict }

export function calculateWorkdays(input: WorkdaysInput): WorkdaysResult & {
  readonly weekdays?: number
  readonly workdays?: number
  readonly commuteDays?: number
} {
  validateWorkdaysInput(input)
  const { year, vacationDays: vacation, sickDays: sick, homeOfficeDays: homeOffice } = input
  const holidays = input.publicHolidays ?? 0

  const weekdays = weekdaysByWay(year, input).reduce((sum, count) => sum + count, 0) - sharedWeekdays(year, input)
  const workdays = weekdays - holidays - vacation - sick
  if (workdays < 0) {
    return {
      kind: 'widerspruch',
      conflict: {
        kind: 'urlaub-krank-uebersteigt-wochentage',
        weekdays,
        vacationDays: vacation,
        sickDays: sick,
      },
    }
  }
  // A commute can start after a period spent exclusively at home. In the
  // absence of employment dates only the annual calendar limits home work.
  const annualWorkdays = weekdaysInYear(year, input.workdays) - holidays - vacation - sick
  if (homeOffice > annualWorkdays) {
    return {
      kind: 'widerspruch',
      conflict: { kind: 'homeoffice-uebersteigt-werktage', workdays: annualWorkdays, homeOfficeDays: homeOffice },
    }
  }
  return {
    kind: 'bestimmt',
    weekdays,
    workdays,
    commuteDays: Math.max(0, workdays - homeOffice),
  }
}

export interface CommuterAllowanceInput {
  readonly oneWayKm: number
  readonly days: number
  readonly year: number
  readonly withCar: boolean
}

interface Tier {
  readonly firstKm: number
  readonly rateFirst: number
  readonly rateAdditional: number
}

/**
 * The rates of a year before the tax parameters begin; from 2022 on they come from `getTaxYearParameters`.
 * 2021: 0,30 € and 0,35 € from the 21st kilometre (§ 9 Abs. 1 Satz 3 Nr. 4 Satz 8 Buchst. a EStG).
 */
const TIERS: Readonly<Record<number, Tier>> = {
  2021: { firstKm: 20, rateFirst: 0.3, rateAdditional: 0.35 },
}

const MAXIMUM_AMOUNT_WITHOUT_CAR = 4500

/** Distance commuter allowance per § 9 Abs. 1 Nr. 4 EStG: only full kilometres count; the 4,500 € cap applies only without car. */
export function commuterAllowance(input: CommuterAllowanceInput): number {
  const { oneWayKm: kmInput, days, year, withCar } = input

  if (!Number.isFinite(kmInput) || kmInput < 0) throw new RangeError('km must be a non-negative finite number')
  if (!Number.isInteger(days) || days < 0) throw new RangeError('days must be a non-negative integer')

  let firstKmLimit: number
  let rateFirst: number
  let rateAdditional: number
  let maxCap = MAXIMUM_AMOUNT_WITHOUT_CAR

  if (isSupportedIncomeTaxYear(year)) {
    const commute = getTaxYearParameters(year).commute
    firstKmLimit = commute.firstKmThreshold
    rateFirst = commute.rateFirstEur
    rateAdditional = commute.rateAdditionalEur
    maxCap = commute.maxWithoutCarEur
  } else {
    const tier = TIERS[year]
    if (tier === undefined) throw new RangeError(`no commuter allowance rates for ${year}`)
    firstKmLimit = tier.firstKm
    rateFirst = tier.rateFirst
    rateAdditional = tier.rateAdditional
  }

  const km = Math.floor(kmInput)
  const firstKm = Math.min(km, firstKmLimit)
  const additionalKm = km - firstKm
  // Whole euros, rounded up as the tax office does on the notice (5.392,36 € → 5.393 €, ADR-0094); the
  // cents are fixed first so a float like 906,6800000001 does not gain a euro.
  const amount = Math.ceil(days * (firstKm * centsFromEuro(rateFirst) + additionalKm * centsFromEuro(rateAdditional)) / 100)
  return withCar ? amount : Math.min(amount, maxCap)
}

/** One way to work in a year, valid from/to (DD.MM.YYYY; null = start/end of the year) (ADR-0079). */
export interface WayToWork {
  readonly oneWayKm: number
  readonly withCar: boolean
  readonly from: string | null
  readonly to: string | null
  /**
   * Days the first place of work was actually visited on this way, as the user states them (ADR-0093).
   * They stand as given; without them the days are derived from working days less days off.
   */
  readonly days?: number | null
}

function dayIndex(year: number, date: string | null, fallback: number): number {
  const m = date ? /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(date) : null
  if (!m) return fallback
  const y = Number(m[3])
  if (y < year) return 0
  if (y > year) return calendarDaysInYear(year) - 1
  return Math.round((Date.UTC(year, Number(m[2]) - 1, Number(m[1])) - Date.UTC(year, 0, 1)) / 86_400_000)
}

/** Working weekdays between two dates of the year, both included. */
export function weekdaysInPeriod(year: number, workdays: readonly IsoWeekday[], from: string | null, to: string | null): number {
  const set = new Set(workdays)
  const first = dayIndex(year, from, 0)
  const last = dayIndex(year, to, calendarDaysInYear(year) - 1)
  let count = 0
  for (let d = first; d <= last; d++) if (set.has(isoWeekdayAt(year, d))) count++
  return count
}

/**
 * The year's commute days shared among the ways to work by the weekdays each one lasted; days off and
 * home office are known only for the year, so they fall evenly. One way without dates keeps all days.
 */
export function commuteDaysByWay(year: number, workdays: readonly IsoWeekday[], commuteDays: number, ways: readonly Pick<WayToWork, 'from' | 'to' | 'days'>[]): number[] {
  // Days the user stated for a way stand; only the other ways get a derived share.
  let remaining = Math.max(0, commuteDays - ways.reduce((total, way) => total + (way.days ?? 0), 0))
  return derivedDaysByWay(year, workdays, commuteDays, ways).map((derived, i) => {
    const stated = ways[i]!.days
    if (stated != null) return stated
    const days = Math.min(derived, remaining)
    remaining -= days
    return days
  })
}

function derivedDaysByWay(year: number, workdays: readonly IsoWeekday[], commuteDays: number, ways: readonly Pick<WayToWork, 'from' | 'to'>[]): number[] {
  if (ways.length === 0) return []
  if (ways.length === 1 && ways[0]!.from === null && ways[0]!.to === null) return [commuteDays]
  const yearWeekdays = weekdaysInYear(year, workdays)
  if (yearWeekdays === 0) return ways.map(() => 0)
  const shares = ways.map((w) => Math.round((commuteDays * weekdaysInPeriod(year, workdays, w.from, w.to)) / yearWeekdays))
  const excess = shares.reduce((s, n) => s + n, 0) - commuteDays
  if (excess > 0) shares[shares.length - 1] = Math.max(0, shares.at(-1)! - excess)
  return shares
}

/** The allowance for each way to work (§ 9 Abs. 1 Nr. 4 EStG), in the order given. */
export function commuterAllowanceByWay(year: number, workdays: readonly IsoWeekday[], commuteDays: number, ways: readonly WayToWork[]): { days: number; allowance: number }[] {
  const days = commuteDaysByWay(year, workdays, commuteDays, ways)
  return ways.map((w, i) => ({ days: days[i]!, allowance: commuterAllowance({ oneWayKm: w.oneWayKm, days: days[i]!, year, withCar: w.withCar }) }))
}

/** Dates typed into the commute mask must be real dates in this return's year. */
export function validCommutePeriod(year: number, from?: string | null, to?: string | null): boolean {
  const valid = (date: string | null | undefined) => {
    if (!date) return true
    if (!/^\d{2}\.\d{2}\.\d{4}$/.test(date)) return false
    const [day, month, y] = date.split('.').map(Number)
    if (year !== y || !day || !month) return false
    const d = new Date(Date.UTC(year, month - 1, day))
    return d.getUTCDate() === day && d.getUTCMonth() === month - 1
  }
  return valid(from) && valid(to) && dayIndex(year, from ?? null, 0) <= dayIndex(year, to ?? null, calendarDaysInYear(year) - 1)
}

/** § 4 Abs. 5 Satz 1 Nr. 6c Satz 2 EStG: home work can coincide with a journey if no other workplace is permanently available. */
function journeysMayOverlap(year: number, input: CommutePeriods): boolean {
  return appliesFrom('homeOfficeReform', year) && input.otherWorkplaceAvailable === false
}

export function missingHomeOfficeWorkplace(year: number, inputs: {
  readonly homeOfficeDays?: number | null | undefined
  readonly otherWorkplaceAvailable?: boolean | null | undefined
  readonly claimHomeOffice?: boolean | null | undefined
} | null): boolean {
  return appliesFrom('homeOfficeReform', year) && !!inputs?.homeOfficeDays && inputs.claimHomeOffice !== false && inputs.otherWorkplaceAvailable == null
}

interface CommutePeriods {
  readonly travelDays?: number | null | undefined
  readonly otherWorkplaceAvailable?: boolean | null | undefined
  readonly periodFrom?: string | null | undefined
  readonly periodTo?: string | null | undefined
  readonly secondFrom?: string | null | undefined
  readonly secondTo?: string | null | undefined
  readonly secondTravelDays?: number | null | undefined
  readonly secondOneWayKm?: number | null | undefined
  readonly secondTransport?: string | null | undefined
  readonly secondWorkplace?: string | null | undefined
  readonly secondPublicHolidayRegion?: string | null | undefined
}

export function hasSecondWay(input: CommutePeriods): boolean {
  return input.secondOneWayKm != null || input.secondTransport != null || input.secondTravelDays != null ||
    !!(input.secondWorkplace || input.secondFrom || input.secondTo || input.secondPublicHolidayRegion)
}

/** A missing end covers the rest of the year. A missing start covers it from January. */
export function validCommutePeriods(year: number, input: CommutePeriods): boolean {
  if (!validCommutePeriod(year, input.periodFrom, input.periodTo)) return false
  if (!hasSecondWay(input)) return true
  if (!validCommutePeriod(year, input.secondFrom, input.secondTo) || !input.periodTo || !input.secondFrom) return false
  const end = dayIndex(year, input.periodTo, 0)
  const start = dayIndex(year, input.secondFrom, 0)
  if (end < start) return true
  // Concurrent routes require actual journey counts on both routes. Never allocate a day twice.
  return input.travelDays != null && input.secondTravelDays != null &&
    dayIndex(year, input.periodFrom ?? null, 0) <= start &&
    dayIndex(year, input.secondTo ?? null, calendarDaysInYear(year) - 1) >= end
}

function sharedWeekdays(year: number, input: CommutePeriods & { readonly workdays: readonly IsoWeekday[] }) {
  return input.periodTo && input.secondFrom ? weekdaysInPeriod(year, input.workdays, input.secondFrom, input.periodTo) : 0
}

interface CommuteCalendarInput extends CommutePeriods {
  readonly workdays: readonly IsoWeekday[]
  readonly publicHolidays?: number | null | undefined
  readonly publicHolidayRegion?: string | null | undefined
  readonly travelDays?: number | null | undefined
  readonly vacationDays: number
  readonly sickDays: number
  readonly homeOfficeDays: number
}

function weekdaysByWay(year: number, input: CommutePeriods & { readonly workdays: readonly IsoWeekday[] }) {
  const first = weekdaysInPeriod(year, input.workdays, input.periodFrom ?? null, input.periodTo ?? null)
  return hasSecondWay(input) ? [first, weekdaysInPeriod(year, input.workdays, input.secondFrom ?? null, input.secondTo ?? null)] : [first]
}

// Round once. Where the user has counted journeys already, only the remaining
// weekdays are available to absorb a share of the annual absence total.
function distribute(total: number, weights: number[], capacity: number[]): number[] | null {
  const sum = weights.reduce((n, w) => n + w, 0)
  if (total < 0 || capacity.some(n => n < 0) || total > capacity.reduce((n, w) => n + w, 0)) return null
  if (weights.length === 1) return [total]
  const share = sum ? Math.round(total * weights[0]! / sum) : 0
  const first = Math.max(total - capacity[1]!, Math.min(capacity[0]!, share))
  return [first, total - first]
}

// Allow coincident home days only to accommodate stated journeys. Never
// derive an extra journey from the absence of another workplace (§ 4 Abs. 5 Satz 1 Nr. 6c EStG).
function allocateDaysOff(year: number, input: CommuteCalendarInput, weekdays: number[], holidays: number[], free: number[]) {
  const away = input.vacationDays + input.sickDays
  const capacity = free.map((n, i) => n - holidays[i]!)
  const remaining = capacity.reduce((sum, n) => sum + n, 0) - away
  const outside = weekdaysInYear(year, input.workdays) - weekdays.reduce((sum, n) => sum + n, 0)
  const stated = (input.travelDays ?? 0) + (input.secondTravelDays ?? 0)
  const limit = remaining + outside + (journeysMayOverlap(year, input) ? stated : 0)
  if (input.homeOfficeDays > limit) return null
  const atHome = free.every((_, i) => (i === 0 ? input.travelDays : input.secondTravelDays) != null) && journeysMayOverlap(year, input)
    ? 0 : Math.min(input.homeOfficeDays, Math.max(0, remaining))
  return distribute(away + atHome, weekdays, capacity)
}

export interface CommutePeriodDays {
  readonly weekdays: number
  readonly holidays: number
  readonly daysOff: number
  readonly commuteDays: number
}

/** One calendar for the preview, assessment estimate and official forms. A gap can include home work but never journeys. */
export function commuteCalendarByWay(year: number, input: CommuteCalendarInput): CommutePeriodDays[] | null {
  if (!validCommutePeriods(year, input)) return null
  const weekdays = weekdaysByWay(year, input)
  const stated = [input.travelDays, input.secondTravelDays]
  const shared = sharedWeekdays(year, input)
  if (shared) {
    const available = weekdays[0]! + weekdays[1]! - shared - effectivePublicHolidays(year, input) - input.vacationDays - input.sickDays
    const journeys = (input.travelDays ?? 0) + (input.secondTravelDays ?? 0)
    if (journeys + (journeysMayOverlap(year, input) ? 0 : input.homeOfficeDays) > available) return null
  }
  const free = weekdays.map((n, i) => n - (stated[i] ?? 0))
  const region = input.publicHolidayRegion
  const count = (publicHolidayRegion?: string | null, periodFrom?: string | null, periodTo?: string | null) =>
    effectivePublicHolidays(year, { workdays: input.workdays, publicHolidayRegion, periodFrom, periodTo })
  const automatic = [count(region, input.periodFrom, input.periodTo)]
  if (weekdays.length === 2) automatic.push(count(input.secondPublicHolidayRegion ?? region, input.secondFrom, input.secondTo))
  // The form also persists an unchanged suggestion. Keep the actual holiday dates
  // unless the user supplied a different annual total.
  const holidays = input.publicHolidays == null || input.publicHolidays === automatic.reduce((sum, h) => sum + h, 0)
    ? automatic : distribute(input.publicHolidays, weekdays, free)
  if (!holidays) return null
  const daysOff = allocateDaysOff(year, input, weekdays, holidays, free)
  if (!daysOff) return null
  return weekdays.map((n, i) => ({
    weekdays: n, holidays: holidays[i]!, daysOff: daysOff[i]!,
    commuteDays: stated[i] ?? n - holidays[i]! - daysOff[i]!,
  }))
}

interface Attendance extends CommutePeriods {
  readonly vacationDaysKnown?: boolean | null | undefined
  readonly sickDaysKnown?: boolean | null | undefined
  readonly homeOfficeDaysKnown?: boolean | null | undefined
  readonly travelDays?: number | null | undefined
  readonly secondTravelDays?: number | null | undefined
  readonly oneWayKm?: number | null | undefined
  readonly transport?: string | null | undefined
  readonly secondOneWayKm?: number | null | undefined
  readonly secondTransport?: string | null | undefined
  readonly secondFrom?: string | null | undefined
  readonly secondTo?: string | null | undefined
  readonly secondWorkplace?: string | null | undefined
  readonly secondPublicHolidayRegion?: string | null | undefined
}

/** A stated count, including zero, replaces the calendar estimate for that route only. */
export function commuteIncomplete(a: Attendance): boolean {
  const unknown = a.vacationDaysKnown === false || a.sickDaysKnown === false || a.homeOfficeDaysKnown === false
  const first = a.oneWayKm != null || a.transport != null || a.travelDays != null
  const second = hasSecondWay(a)
  return (first && (a.oneWayKm == null || a.transport == null || (unknown && a.travelDays == null))) ||
    (second && (!a.periodTo || !a.secondFrom || a.secondOneWayKm == null || a.secondTransport == null || (unknown && a.secondTravelDays == null)))
}
