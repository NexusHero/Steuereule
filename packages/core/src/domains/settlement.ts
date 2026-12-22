import { asCents, type Cents } from '../common/cents'
import type { ComparisonValues } from './return-comparison'

// Only comparable, additive settlement lines. Gross income, taxable income and
// withheld wage tax are upstream figures, never a second credit in the bridge.
const settlementLines = ['festgesetzteSteuer', 'solidaritaetszuschlag', 'kirchensteuer', 'anrechnung', 'vorauszahlungen'] as const
type Line = typeof settlementLines[number]

function difference(left?: Cents, right?: Cents) {
  return left == null || right == null ? null : asCents(right - left)
}

/** @pure-helper The unexplained amount includes all unknown lines. A missing balance is not zero. */
export function reconcileSettlement(left: ComparisonValues, right: ComparisonValues) {
  const change = difference(left.erstattung?.amount, right.erstattung?.amount)
  const steps = settlementLines.flatMap(field => {
    const before = left[field]?.amount
    const after = right[field]?.amount
    if (before == null || after == null || before === after) return []
    return [{ field, before, after, effect: settlementEffect(field, before, after) }]
  })
  const explained = asCents(steps.reduce((n, step) => n + step.effect, 0))
  return { steps, difference: change, explained, remainder: change == null ? null : asCents(change - explained) }
}

function settlementEffect(field: Line, before: Cents, after: Cents) {
  const payment = field === 'anrechnung' || field === 'vorauszahlungen'
  return asCents(payment ? after - before : before - after)
}

/** @pure-helper Reprice one payment without treating any other changed figure as known. */
export function paymentVariant(left: ComparisonValues, right: ComparisonValues) {
  const before = left.erstattung?.amount
  const original = left.vorauszahlungen?.amount
  const proposed = right.vorauszahlungen?.amount
  if (before == null || original == null || proposed == null) return null
  const effect = settlementEffect('vorauszahlungen', original, proposed)
  const after = asCents(before + effect)
  return { before, after, effect, remainder: difference(after, right.erstattung?.amount) }
}
