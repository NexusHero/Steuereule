import { AMOUNT_LATER, CAPITAL_UNCLEAR, RENTAL_UNCLEAR } from '@steuereule/core'

/** The markers a whole-euro column or answer holds instead of an amount: nothing to count. */
const NOT_AN_AMOUNT: ReadonlySet<string> = new Set([CAPITAL_UNCLEAR, RENTAL_UNCLEAR, AMOUNT_LATER])

/**
 * A whole-euro amount as the app stores it. Every write path admits only digits: the child DTO
 * (`@Matches(/^\d{1,7}$/)`), the capital and rental services (`isValidCapitalAmount`,
 * `isValidRentalAmount`) and the confirmation path (`validateFieldValue`, kind `amount`).
 *
 * Nothing, „unklar“ and „später“ count as 0. Anything else (a decimal, a negative, text) is a row no
 * write path produces: it throws instead of counting as 0, so a refund is never computed from an amount
 * that was silently dropped. The message names the field, never the value.
 */
export function storedWholeEuros(value: string | null | undefined, field: string): number {
  if (value === null || value === undefined || value === '' || NOT_AN_AMOUNT.has(value)) return 0
  if (/^\d+$/.test(value)) return Number(value)
  throw new Error(`The stored value of "${field}" is not a whole-euro amount.`)
}
