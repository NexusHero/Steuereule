import { asCents, fieldSpec, fieldUnit, roundHalfUp, WHOLE_EURO, type Cents, type Screen } from '@steuereule/core'

/** These three readers report the actual EUR cents. Only their mask suggestions
 * follow the step of the destination field. A year is never a money amount. */
export function taxDocumentValue(screen: Screen, field: string, value: string | number): string | { cent: Cents } {
  const unit = fieldUnit(screen, field)
  if (!unit) return String(value)
  if (unit !== 'cent' || typeof value !== 'number') throw new RangeError('Expected document cents')
  const cents = asCents(value)
  return { cent: fieldSpec(screen, field)?.value.kind === 'decimal' ? cents : roundHalfUp(cents, WHOLE_EURO) }
}
