import { incomeTax, splittingTariff } from '../../math/tarif'
import { valueForYear, WAGE_TAX_ALLOWANCE_STEPS } from '../../math/tax-parameters'

export interface RefundWait {
  readonly year: number
  /** Whole months from `from` to `to`. */
  readonly months: number
  /** The middle of the tax year: wage tax is withheld evenly, so the overpayment grows from here on average. */
  readonly from: string
  readonly to: string
}

/**
 * How long a refund lay with the tax office (ADR-0120): whole months from the middle of the tax year (1 July,
 * § 38 Abs. 3 EStG: the wage tax is withheld with every payment of wages) to the day of the Bescheid. A back
 * payment, a refund of zero or a Bescheid dated before the middle of its year waited for nothing.
 */
export function refundWait(input: { readonly year: number; readonly assessmentDate: string | null; readonly refund: number | null }): RefundWait | null {
  if (input.assessmentDate === null || input.refund === null || input.refund <= 0) return null
  const [yearTo, monthTo] = input.assessmentDate.split('-').map(Number) as [number, number]
  // The start is the 1st, so every day of the month of the Bescheid completes the months before it.
  const monthsBetween = (yearTo - input.year) * 12 + (monthTo - 7)
  if (monthsBetween < 0) return null
  return { year: input.year, months: monthsBetween, from: `${input.year}-07-01`, to: input.assessmentDate }
}

export interface WorkExpenseAllowanceHint {
  /** The work expenses above the Arbeitnehmer-Pauschbetrag. */
  readonly excess: number
  /** The income tax that excess saved, by the tariff on the Bescheid's taxable income. */
  readonly taxSaved: number
  /** The excess accounts for more than half of the refund. */
  readonly mostOfRefund: boolean
  /** The hint on the Freibetrag on the Lohnsteuerkarte (§ 39a EStG): most of the refund, and above the limit of the application. */
  readonly suggestAllowance: boolean
}

/**
 * When work expenses made up most of the refund (ADR-0120): the income tax the work expenses above the
 * Arbeitnehmer-Pauschbetrag (§ 9a Satz 1 Nr. 1 Buchst. a EStG) saved, against the refund. Only that excess can
 * be entered as a Freibetrag (§ 39a Abs. 1 Satz 1 Nr. 1 EStG), and only when it is above the limit of the
 * application (§ 39a Abs. 2 Satz 4 EStG).
 */
export function workExpenseAllowanceHint(input: {
  readonly year: number
  readonly filingType: 'einzel' | 'zusammen'
  readonly taxableIncome: number
  readonly workExpenses: number
  readonly lumpSum: number
  readonly refund: number
}): WorkExpenseAllowanceHint {
  const excess = Math.max(0, input.workExpenses - input.lumpSum)
  const tariff = (taxableIncome: number) => (input.filingType === 'zusammen' ? splittingTariff(taxableIncome, 0, input.year) : incomeTax(taxableIncome, input.year))
  const taxSaved = excess === 0 ? 0 : Math.round(tariff(input.taxableIncome + excess) - tariff(input.taxableIncome))
  const mostOfRefund = input.refund > 0 && taxSaved * 2 > input.refund
  const limit = valueForYear(WAGE_TAX_ALLOWANCE_STEPS, input.year).applicationLimitEur
  return { excess, taxSaved, mostOfRefund, suggestAllowance: mostOfRefund && excess > limit }
}
