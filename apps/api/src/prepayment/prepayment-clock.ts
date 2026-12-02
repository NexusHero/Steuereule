import { todayIso } from '@steuereule/core'

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

/**
 * The day the prepayment proposal counts from (#652, ADR-0119): today in Berlin. The e2e stack fixes it with
 * PREPAYMENT_TODAY, since which due dates are open and how many months of the book are over depend on the
 * day; production refuses to start with it (and `checkProductionConfig` names it).
 */
export function prepaymentClockFrom(env: NodeJS.ProcessEnv = process.env): () => string {
  const fixed = env.PREPAYMENT_TODAY?.trim()
  if (fixed === undefined || fixed === '') return todayIso
  if (env.NODE_ENV === 'production') throw new Error('PREPAYMENT_TODAY is set in production — refusing to start (a real user gets today, ADR-0119).')
  if (!ISO_DAY.test(fixed)) throw new Error(`PREPAYMENT_TODAY must be an ISO date yyyy-mm-dd, is "${fixed}"`)
  return () => fixed
}
