import { asCents, documentFieldCents, fieldUnit, WHOLE_EURO, type Cents, type Screen } from '@steuereule/core'

/** These three readers report the actual EUR cents. Only their mask suggestions
 * follow the step of the destination field. A year is never a money amount. */
export function taxDocumentValue(screen: Screen, field: string, value: string | number): string | { cent: Cents } {
  const unit = fieldUnit(screen, field)
  if (!unit) return String(value)
  if (unit !== 'cent' || typeof value !== 'number') throw new RangeError('Expected document cents')
  return { cent: documentFieldCents(screen, field, asCents(value)) }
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
