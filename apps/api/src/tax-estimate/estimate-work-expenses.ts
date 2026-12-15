import { asCents, centsFromEuro, type Cents, type WorkExpenseParts, type Answers, euroFromCents, workExpenseCents, commuteIncomplete, calculateWorkdays, effectivePublicHolidays, employeeFromAnswers, furtherWorkExpenseCents, homeOfficeAllowance } from '@steuereule/core'
import type { CommuteInputs } from '../commute/commute.repository.js'
import { allowanceOverWays } from '../commute/ways-to-work.js'

/**
 * The Werbungskosten parts as the estimate counts them (ADR-0098 §2): the Entfernungspauschale, the
 * Homeoffice-Pauschale, the Arbeitsmittel, and the rest (professional bodies, account fees, other
 * costs, a move and training). Their sum is what `taxEstimateEmployee` gets as Werbungskosten.
 */
export function workExpensePartsCents(
  year: number,
  path: CommuteInputs | null,
  answers: Answers,
): WorkExpenseParts<Cents> | null {
  const numbers = employeeFromAnswers(answers)
  const arbeitsmittel = workExpenseCents(path?.workEquipmentEur)
  const fahrtweg = commuterAllowanceFrom(year, path)
  if (fahrtweg === null) return null
  return {
    fahrtweg: centsFromEuro(fahrtweg),
    homeoffice: centsFromEuro(homeOfficeAllowanceFrom(year, path)),
    arbeitsmittel,
    sonstiges: asCents(furtherWorkExpenseCents(path) - arbeitsmittel + centsFromEuro(numbers.relocationCosts) + centsFromEuro(numbers.trainingCosts)),
  }
}

/**
 * The work expenses an employee entered, before the Arbeitnehmer-Pauschbetrag is compared with them: ways to
 * work, home office, further work expenses, relocation and training. Null when the stored ways to work cannot
 * be priced. The preview of the running year reads it for the hint on the lump sum (ADR-0129).
 */
export function enteredEmployeeWorkExpenses(year: number, path: CommuteInputs | null, answers: Answers): number | null {
  const allowance = workExpensesAllowance(year, path)
  if (allowance === null) return null
  const numbers = employeeFromAnswers(answers)
  return allowance + numbers.relocationCosts + numbers.trainingCosts
}

export function workExpensesAllowance(year: number, path: CommuteInputs | null): number | null {
  const commute = commuterAllowanceFrom(year, path)
  return commute === null ? null : commute + homeOfficeAllowanceFrom(year, path) + euroFromCents(furtherWorkExpenseCents(path))
}

/**
 * The Entfernungspauschale of the stored commute: 0 without a commute or without a way to work. Null when the
 * stored days contradict each other or the core rejects the inputs (a RangeError: no weekday, a distance it
 * cannot price, a year without rates). That is an open item for the user, never 0: a 0 would shrink the
 * refund without a word. Any other error is a bug and propagates.
 */
export function commuterAllowanceFrom(year: number, path: CommuteInputs | null): number | null {
  if (path === null) return 0
  if (commuteIncomplete(path)) return null
  try {
    const days = calculateWorkdays({ ...path, year: year, publicHolidays: effectivePublicHolidays(year, path) })
    if (days.kind !== 'bestimmt') return null
    return allowanceOverWays(year, path)
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/** Homeoffice-Pauschale from the home-office days of the Arbeitstage mask (#450 Teil 6). */
function homeOfficeAllowanceFrom(year: number, path: CommuteInputs | null): number {
  return path?.homeOfficeDays && path.claimHomeOffice !== false ? homeOfficeAllowance(year, path.homeOfficeDays) : 0
}
