import { asCents, type Cents, centsFromEuro, euroFromCents, floorShare, floorToUnit, scaleCents, WHOLE_EURO } from '../common/cents'
import { PREPAYMENT_MINIMUM_STEPS, valueForYear } from '../math/tax-parameters'

type CentRange = { readonly from: Cents; readonly to: Cents }

/**
 * Whether to ask the tax office to adjust the income tax prepayments of a year (§ 37 Abs. 3 EStG), and
 * to which amounts. The base is the app's own estimate of the year: the tax its prepayments should cover,
 * as a range. The app proposes only when the WHOLE range lies at least 400 € a year away from the
 * prepayments the notice set, in either direction (§ 37 Abs. 5 EStG: prepayments are set from 400 € a
 * year and 100 € a due date; ADR-0119). A reduction goes down to the upper end of the range, so that
 * even the highest estimate is still paid in advance; an increase goes up to the lower end, so that no
 * more is paid than the lowest estimate asks. Only the due dates still ahead change.
 */

/** § 37 Abs. 5 EStG: the least prepayments of a year and of a due date; the app's threshold for a proposal (ADR-0119). */
export function prepaymentMinimums(year: number): { readonly perYearEur: number; readonly perDateEur: number } {
  return valueForYear(PREPAYMENT_MINIMUM_STEPS, year)
}

/** Whole euros, rounded down / up (§ 37 Abs. 3 EStG asks for no particular rounding; the notice is in whole euros). */
const floorEuro = (amount: Cents): Cents => floorToUnit(amount, WHOLE_EURO)
const ceilEuro = (amount: Cents): Cents => asCents(-floorEuro(asCents(-amount)))

const DUE_MONTHS = ['03', '06', '09', '12'] as const

/** The four due dates of § 37 Abs. 1 EStG: 10 March, 10 June, 10 September, 10 December. */
export function prepaymentDueDates(year: number): readonly [string, string, string, string] {
  const [march, june, september, december] = DUE_MONTHS.map((month) => `${year}-${month}-10`)
  return [march!, june!, september!, december!]
}

/** § 37 Abs. 1 EStG: the next due date after today; on the due date itself the payment is already due. */
export function nextPrepaymentDueDate(today: string): string {
  const year = Number(today.slice(0, 4))
  return [...prepaymentDueDates(year), ...prepaymentDueDates(year + 1)].find((date) => date > today)!
}

/**
 * @pure-helper The months of `year` that are over before `today`: 0 in its January (and before it), 12 once
 * it has ended. The base of the projection of the book (ADR-0119).
 */
export function completedMonthsOf(year: number, today: string): number {
  const todayYear = Number(today.slice(0, 4))
  if (todayYear < year) return 0
  if (todayYear > year) return 12
  return Number(today.slice(5, 7)) - 1
}

/**
 * @pure-helper What was booked in the first `completedMonths` months of the year, projected to twelve
 * (ADR-0119: the profit so far, divided by the months that are over, times twelve). A projection, not a
 * forecast: a seasonal business is projected wrongly, and the app says it is a projection.
 */
export function projectToYearEnd(eur: number, completedMonths: number): number {
  if (!Number.isInteger(completedMonths) || completedMonths < 1 || completedMonths > 12) throw new RangeError(`projectToYearEnd: 1 to 12 completed months, got ${completedMonths}.`)
  return euroFromCents(scaleCents(centsFromEuro(eur), 12, completedMonths))
}

/** The notice on prepayments (Vorauszahlungsbescheid) of one year, as the user entered it. */
export interface PrepaymentNotice {
  readonly year: number
  /** The date printed on the notice, ISO yyyy-mm-dd; null when not entered. */
  readonly noticeDate: string | null
  /**
   * Cents in whole-euro steps per due date (10.3., 10.6., 10.9., 10.12.): income tax with Soli and church tax, as the
   * prepayments are credited in the estimate (ADR-0081).
   */
  readonly amountsEur: readonly [Cents, Cents, Cents, Cents]
}

export interface PrepaymentAdjustmentInput {
  readonly notice: PrepaymentNotice
  /**
   * The tax of the year the prepayments should cover, by the estimate: income tax, Soli and church tax
   * after the withheld taxes, before the prepayments. Negative ends (a refund) count as nothing to pay.
   */
  readonly expectedTax: CentRange
  /** ISO yyyy-mm-dd. */
  readonly today: string
}

export interface PrepaymentDate {
  readonly date: string
  readonly fixedEur: Cents
  readonly proposedEur: Cents
  /** False for a due date that has come: its amount stays as set. */
  readonly open: boolean
}

export type PrepaymentAdjustment =
  | {
      readonly kind: 'none'
      /**
       * `range-covers`: the prepayments lie inside the estimate's range. `below-threshold`: the whole range
       * is less than 400 € away. `no-date-left`: every due date of the year has come.
       */
      readonly reason: 'range-covers' | 'below-threshold' | 'no-date-left'
      readonly fixedEur: Cents
      readonly expectedTax: CentRange
    }
  | {
      /** `reduce`: Herabsetzung; `increase`: freiwillige Erhöhung. */
      readonly kind: 'reduce' | 'increase'
      readonly fixedEur: Cents
      readonly expectedTax: CentRange
      /**
       * The prepayments of the year after the adjustment, whole euros. Can be less than the dates that have
       * come already brought: the tax office pays the excess back.
       */
      readonly targetEur: Cents
      /** targetEur − fixedEur: negative for a reduction. */
      readonly differenceEur: Cents
      /** The target is under 400 €: no prepayments are set at all (§ 37 Abs. 5 Satz 1 EStG). */
      readonly belowMinimum: boolean
      readonly dates: readonly PrepaymentDate[]
    }

function assertWholeEuros(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount % WHOLE_EURO !== 0 || amount < 0) throw new Error(`prepaymentAdjustment: an amount of the notice is whole non-negative euros, got ${amount}.`)
}

/** Spreads what the open dates still have to bring evenly over them; the remainder goes onto the last. */
function spread(total: Cents, count: number): Cents[] {
  const each = floorShare(total, 1, count, WHOLE_EURO)
  return Array.from({ length: count }, (_, index) => (index === count - 1 ? asCents(total - each * (count - 1)) : each))
}

/** § 37 Abs. 3 Satz 3, Abs. 5 EStG: whether and how to adjust the prepayments of the notice's year to the estimate. */
export function prepaymentAdjustment(input: PrepaymentAdjustmentInput): PrepaymentAdjustment {
  const minimum = centsFromEuro(prepaymentMinimums(input.notice.year).perYearEur)
  const { notice, today } = input
  notice.amountsEur.forEach(assertWholeEuros)
  if (input.expectedTax.from > input.expectedTax.to) throw new Error('prepaymentAdjustment: the range of the expected tax runs from low to high.')
  const expectedTax = { from: asCents(Math.max(0, input.expectedTax.from)), to: asCents(Math.max(0, input.expectedTax.to)) }
  const fixedEur = asCents(notice.amountsEur.reduce<number>((sum, amount) => sum + amount, 0))
  const none = (reason: Extract<PrepaymentAdjustment, { kind: 'none' }>['reason']): PrepaymentAdjustment => ({ kind: 'none', reason, fixedEur, expectedTax })

  const dueDates = prepaymentDueDates(notice.year)
  const openCount = dueDates.filter((date) => date > today).length
  if (openCount === 0) return none('no-date-left')

  const kind = expectedTax.to <= fixedEur - minimum ? 'reduce' : expectedTax.from >= fixedEur + minimum ? 'increase' : null
  if (kind === null) return none(expectedTax.from <= fixedEur && fixedEur <= expectedTax.to ? 'range-covers' : 'below-threshold')

  const wanted = kind === 'reduce' ? ceilEuro(expectedTax.to) : floorEuro(expectedTax.from)
  const belowMinimum = wanted < minimum
  const targetEur = belowMinimum ? asCents(0) : wanted
  const paidEur = dueDates.reduce((sum, date, index) => (date > today ? sum : sum + notice.amountsEur[index]!), 0)
  const openAmounts = spread(asCents(Math.max(0, targetEur - paidEur)), openCount)
  let nextOpen = 0
  const dates = dueDates.map((date, index): PrepaymentDate => {
    const fixed = notice.amountsEur[index]!
    if (belowMinimum) return { date, fixedEur: fixed, proposedEur: asCents(0), open: date > today }
    if (date <= today) return { date, fixedEur: fixed, proposedEur: fixed, open: false }
    return { date, fixedEur: fixed, proposedEur: openAmounts[nextOpen++]!, open: true }
  })
  // When the dates that have come already bring more than the target, the open ones go to 0 € and the
  // tax office pays back the excess once it lowers the year's prepayments.
  return { kind, fixedEur, expectedTax, targetEur, differenceEur: asCents(targetEur - fixedEur), belowMinimum, dates }
}
