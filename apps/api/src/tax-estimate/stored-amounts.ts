import { asCents, RENTAL_UNCLEAR, WHOLE_EURO, type Cents } from '@steuereule/core'

/** These Anlage V fields store cents and accept only whole euros. Never rescale or log a stored amount. */
export function storedWholeEuroCents(value: Cents | typeof RENTAL_UNCLEAR | null | undefined, field: string): Cents {
  if (value == null || value === RENTAL_UNCLEAR) return asCents(0)
  if (!Number.isSafeInteger(value) || value < 0 || value % WHOLE_EURO !== 0) {
    throw new Error(`The stored value of "${field}" is not a whole-euro amount.`)
  }
  return value
}
