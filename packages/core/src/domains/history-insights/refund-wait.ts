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
