import { asCents, documentFieldCents, fieldUnit, type Cents, type Screen } from '@steuereule/core'

/** These three readers report the actual EUR cents. Only their mask suggestions
 * follow the step of the destination field. A year is never a money amount. */
export function taxDocumentValue(screen: Screen, field: string, value: string | number): string | { cent: Cents } {
  const unit = fieldUnit(screen, field)
  if (!unit) return String(value)
  if (unit !== 'cent' || typeof value !== 'number') throw new RangeError('Expected document cents')
  return { cent: documentFieldCents(screen, field, asCents(value)) }
}

/** Retain the exact payment for each due date, including an explicit zero. */
export function paymentFields(amounts: readonly (Cents | null)[]) {
  return amounts.map((value, i) => ({ field: 'amount' + (i + 1), value: value ?? undefined }))
}
