// What a scenario expects of the Cockpit estimate, checked on the text the card shows. Pure, so the rules
// are tested without a browser (estimate-text.test.mjs).

/** The whole-euro figures a text names, thousands separated by a dot ("1.076–1.159 €" → [1076, 1159]). */
export function euroFigures(text) {
  return [...text.matchAll(/\d{1,3}(?:\.\d{3})*/g)].map((m) => Number(m[0].replace(/\./g, '')))
}

/**
 * Why `text` is not the estimate the scenario expects, or null when it is.
 *
 * - `expectedText`: a notice instead of an estimate; nothing else is checked.
 * - `direction`: 'Erstattung' or 'Nachzahlung'; without it either one.
 * - `shown`: the amount line exactly as the card shows it ("1.076–1.159 €", or "60.170,82 €" for an exact
 *   figure). It pins the calculation behind the screen: a change to the estimate has to change this line
 *   in the same pull request, where a reviewer sees old and new amount side by side. It is the amount the
 *   application showed when the line was written, not a figure calculated by hand.
 * - `contains`: a figure calculated by hand that must lie inside the range shown.
 * - `minAmount`: the highest figure shown must reach it.
 */
export function estimateProblem(text, { direction, minAmount, expectedText, contains, shown } = {}) {
  if (expectedText !== undefined) return text.includes(expectedText) ? null : `expected estimate to contain "${expectedText}"`
  const named = direction === undefined ? ['Erstattung', 'Nachzahlung'].some((w) => text.includes(w)) : text.includes(direction)
  if (!named) return `expected a ${direction ?? 'refund or back-payment'} estimate`
  const amounts = euroFigures(text)
  if (amounts.length === 0) return 'the estimate names no amount'
  // The card sets a no-break space before the euro sign; a scenario writes an ordinary one.
  const lines = text.split('\n').map((line) => line.replace(/[\u00a0\u202f]/g, ' ').trim())
  if (shown !== undefined && !lines.includes(shown)) return `expected the estimate to show exactly "${shown}"`
  const from = Math.min(...amounts)
  const to = Math.max(...amounts)
  if (contains !== undefined && (contains < from || contains > to)) {
    return `the hand-calculated ${direction ?? 'result'} of ${contains} € is outside the Cockpit's ${from}–${to} €`
  }
  if (minAmount !== undefined && to < minAmount) return `expected amount to be at least ${minAmount} € but got max ${to} €`
  return null
}
