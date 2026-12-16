import { asCents, fieldSpec, fieldUnit, ceilToUnit, floorToUnit, WHOLE_EURO, type Cents, type Screen } from '@steuereule/core'

/** These three readers report the actual EUR cents. Only their mask suggestions
 * follow the step of the destination field. A year is never a money amount. */
export function taxDocumentValue(screen: Screen, field: string, value: string | number): string | { cent: Cents } {
  const unit = fieldUnit(screen, field)
  if (!unit) return String(value)
  if (unit !== 'cent' || typeof value !== 'number') throw new RangeError('Expected document cents')
  const cents = asCents(value)
  if (fieldSpec(screen, field)?.value.kind === 'decimal' || cents % WHOLE_EURO === 0) return { cent: cents }
  // ESt 1 A instructions, p. 5. KAP 16/17 report the amount already used, not a fresh deduction.
  if (screen === 'rente' && field === 'rentenfreibetrag') return { cent: ceilToUnit(cents, WHOLE_EURO) }
  if ((screen === 'rente' && field === 'jahresbetrag') ||
      (screen === 'kapital' && (field === 'kapitalertraege' || field === 'sparerPauschbetrag'))) {
    return { cent: floorToUnit(cents, WHOLE_EURO) }
  }
  throw new RangeError('Missing whole-euro policy for document field ' + screen + '.' + field)
}

/** Keep unexpected fractional instalments available for checking. Never alter an assessed payment. */
export function paymentFields(amounts: readonly (Cents | null)[]) {
  const review: { field: string; amount: Cents }[] = []
  const fields = amounts.map((value, i) => {
    const field = 'amount' + (i + 1)
    if (value !== null && value % WHOLE_EURO !== 0) {
      review.push({ field, amount: value })
      return { field, value: undefined }
    }
    return { field, value: value ?? undefined }
  })
  return { fields, review }
}
