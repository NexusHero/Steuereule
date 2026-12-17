import { asCents, provenanceKey, type Cents, type MarkedValue } from '@steuereule/core'
import type { StoredDraft, StoredUndo } from '../../common/draft-money.js'

const INVOICE = 'haushalt-handwerker-rechnungsbetrag'

function less(value: MarkedValue, contribution: Cents | undefined): MarkedValue {
  return typeof value === 'number' && contribution !== undefined ? asCents(value - contribution) : value
}

/** Remove just one source from a joint proposal. The original snapshots stay the undo baseline. */
export function remainingReceiptSum(action: StoredDraft, receiptId: string, prior: ReadonlyMap<string, StoredUndo>): StoredDraft | null {
  const part = action.countedItems?.find(item => item.receiptId === receiptId)
  const countedItems = action.countedItems?.filter(item => item.receiptId !== receiptId)
  const remainingId = countedItems?.flatMap(item => item.receiptId ?? []).at(-1)
  if (part?.contributionCents === undefined || !remainingId || typeof action.newValue !== 'number') return null

  const key = provenanceKey(action.screen, action.field, action.instance ?? undefined)
  const newValue = asCents(action.newValue - part.contributionCents)
  // A pending sum containing only the already saved receipts has nothing left to apply.
  if (action.status === 'pending' && newValue === action.expectedPreviousValue) return null
  // Removing the last separately confirmed bill may simply reveal the prior total.
  // Restore that snapshot once, without leaving a second applied copy of it.
  if (action.status === 'applied' && action.receiptId === receiptId &&
      action.undoSnapshot?.some(entry => entry.key === key && entry.previousValue === newValue)) return null
  const companionFields = { ...action.companionFields }
  const invoice = companionFields[INVOICE]
  if (typeof invoice === 'number' && part.invoiceCents !== undefined) companionFields[INVOICE] = asCents(invoice - part.invoiceCents)
  const undoSnapshot = action.undoSnapshot?.map(entry => {
    const earlier = prior.get(entry.key)
    const previous = earlier && earlier.appliedValue === entry.previousValue
      ? { previousValue: earlier.previousValue, previousMarking: earlier.previousMarking } : {}
    const appliedValue = entry.key === key ? newValue : entry.key.endsWith('.' + INVOICE) ? less(entry.appliedValue, part.invoiceCents) : entry.appliedValue
    return { ...entry, ...previous, appliedValue }
  })
  const baseline = prior.get(key)
  return {
    ...action, receiptId: remainingId, newValue, countedItems, undoSnapshot, companionFields,
    ...(baseline && baseline.appliedValue === action.expectedPreviousValue
      ? { previousValue: baseline.previousValue, expectedPreviousValue: baseline.previousValue } : {}),
    reason: 'Ein Beleg wurde zurückgenommen. Die Summe enthält nur die übrigen Beträge.',
    effect: 'not-computable', effectHint: 'Bitte prüfe die Wirkung der geänderten Summe erneut.',
    beforeRefundEur: asCents(0), afterRefundEur: asCents(0), deltaEur: asCents(0),
  }
}

/** A later sum can have this total as its undo target. Keep the old value for matching,
 * but restore the corrected total (or the original baseline if the whole draft went away). */
export function recordReceiptBaseline(prior: Map<string, StoredUndo>, snapshot: readonly StoredUndo[], remaining: StoredDraft | null) {
  for (const entry of snapshot) {
    const next = remaining?.undoSnapshot?.find(field => field.key === entry.key)
    if (!next || !remaining?.receiptId) {
      prior.set(entry.key, entry)
      continue
    }
    prior.set(entry.key, {
      ...entry, previousValue: next.appliedValue,
      previousMarking: { provenance: { kind: 'beleg', receiptId: remaining.receiptId }, confirmed: true, proposal: null },
    })
  }
}
