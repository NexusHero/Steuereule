import { type Answers, commuteIncomplete, calculateWorkdays, effectivePublicHolidays, employeeFromAnswers, furtherWorkExpensesEur, homeOfficeAllowance } from '@steuereule/core'
import type { CommuteInputs } from '../commute/commute.repository.js'
import { allowanceOverWays } from '../commute/ways-to-work.js'

/**
 * The Werbungskosten parts as the estimate counts them (ADR-0098 §2): the Entfernungspauschale, the
 * Homeoffice-Pauschale, the Arbeitsmittel, and the rest (professional bodies, account fees, other
 * costs, a move and training). Their sum is what `taxEstimateEmployee` gets as Werbungskosten.
 */
export function workExpenseParts(
  year: number,
  path: CommuteInputs | null,
  answers: Answers,
): { fahrtweg: number; homeoffice: number; arbeitsmittel: number; sonstiges: number } | null {
  const numbers = employeeFromAnswers(answers)
  const arbeitsmittel = path?.workEquipmentEur ?? 0
  const fahrtweg = commuterAllowanceFrom(year, path)
  if (fahrtweg === null) return null
  return {
    fahrtweg,
    homeoffice: homeOfficeAllowanceFrom(year, path),
    arbeitsmittel,
    sonstiges: furtherWorkExpensesEur(path) - arbeitsmittel + numbers.relocationCosts + numbers.trainingCosts,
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
  return commute === null ? null : commute + homeOfficeAllowanceFrom(year, path) + furtherWorkExpensesEur(path)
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
    const days = calculateWorkdays({
      year,
      workdays: path.workdays,
      vacationDays: path.vacationDays,
      sickDays: path.sickDays,
      homeOfficeDays: path.homeOfficeDays,
      publicHolidays: effectivePublicHolidays(year, path),
    })
    if (days.kind !== 'bestimmt') return null
    return allowanceOverWays(year, path, days.commuteDays) ?? 0
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/** Homeoffice-Pauschale from the home-office days of the Arbeitstage mask (#450 Teil 6). */
function homeOfficeAllowanceFrom(year: number, path: CommuteInputs | null): number {
  return path?.homeOfficeDays && path.claimHomeOffice !== false ? homeOfficeAllowance(year, path.homeOfficeDays) : 0
}
