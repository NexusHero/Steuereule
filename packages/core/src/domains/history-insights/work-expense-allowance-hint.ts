import { centsFromEuro } from '../../common/cents'
import { tariffForCents } from '../../common/tariff-charge'
import { valueForYear, WAGE_TAX_ALLOWANCE_STEPS } from '../../math/tax-parameters'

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
 * Arbeitnehmer-Pauschbetrag (§ 9a Satz 1 Nr. 1 Buchst. a EStG, which gives it to every employee, so each spouse's excess is taken on its own) saved, against the refund. Only that excess can
 * be entered as a Freibetrag (§ 39a Abs. 1 Satz 1 Nr. 1 EStG), and only when it is above the limit of the
 * application (§ 39a Abs. 2 Satz 4 EStG).
 */
export function workExpenseAllowanceHint(input: {
  readonly year: number
  readonly filingType: 'einzel' | 'zusammen'
  readonly taxableIncome: number
  /** Each employed person's work expenses and Arbeitnehmer-Pauschbetrag: the excess is per person. */
  readonly persons: readonly { readonly workExpenses: number; readonly lumpSum: number }[]
  readonly refund: number
}): WorkExpenseAllowanceHint {
  const excess = input.persons.reduce((sum, p) => sum + Math.max(0, p.workExpenses - p.lumpSum), 0)
  const tariff = tariffForCents(input.filingType, input.year)
  const taxSaved = excess === 0 ? 0 : tariff(input.taxableIncome + excess) - tariff(input.taxableIncome)
  const mostOfRefund = input.refund > 0 && taxSaved * 2 > input.refund
  const limit = valueForYear(WAGE_TAX_ALLOWANCE_STEPS, input.year).applicationLimitEur
  return { excess, taxSaved, mostOfRefund, suggestAllowance: mostOfRefund && excess > centsFromEuro(limit) }
}
