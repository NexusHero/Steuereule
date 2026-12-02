// node --test e2e/scenarios/helpers/estimate-text.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { estimateProblem, euroFigures } from './estimate-text.mjs'

const RANGE = 'Voraussichtliche Erstattung\nca. 1.118 €\n1.076–1.159 €'
const EXACT = 'Voraussichtliche Nachzahlung\n60.170,82 €'
const ZERO = 'Voraussichtliches Ergebnis\n0 €\nWeder Nachzahlung noch Erstattung: Es fällt keine Steuer an.'

test('reads the whole-euro figures with their thousands separator', () => {
  assert.deepEqual(euroFigures(RANGE), [1118, 1076, 1159])
})

test('accepts the amount line exactly as shown', () => {
  assert.equal(estimateProblem(RANGE, { direction: 'Erstattung', shown: '1.076–1.159 €' }), null)
  assert.equal(estimateProblem(EXACT, { direction: 'Nachzahlung', shown: '60.170,82 €' }), null)
  assert.equal(estimateProblem(ZERO, { shown: '0 €' }), null)
})

test('the no-break space the card sets before the euro sign counts as a space', () => {
  assert.equal(estimateProblem('Voraussichtliche Erstattung\nca. 1.118\u00a0€\n1.076–1.159\u00a0€', { direction: 'Erstattung', shown: '1.076–1.159 €' }), null)
})

test('one euro off at either end of the range is a failure', () => {
  assert.match(estimateProblem(RANGE, { shown: '1.077–1.159 €' }), /show exactly "1\.077–1\.159 €"/)
  assert.match(estimateProblem(RANGE, { shown: '1.076–1.160 €' }), /show exactly/)
})

test('a line that only contains the expected amount does not count', () => {
  // "076–1.159 €" is part of the line, and "11.076–1.159 €" would contain the expected one.
  assert.match(estimateProblem(RANGE, { shown: '076–1.159 €' }), /show exactly/)
  assert.match(estimateProblem('Voraussichtliche Erstattung\n11.076–1.159 €', { shown: '1.076–1.159 €' }), /show exactly/)
})

test('the right amount in the wrong direction is a failure', () => {
  assert.match(estimateProblem(RANGE, { direction: 'Nachzahlung', shown: '1.076–1.159 €' }), /expected a Nachzahlung estimate/)
})

test('a hand-calculated figure must lie inside the range', () => {
  assert.equal(estimateProblem(RANGE, { direction: 'Erstattung', contains: 1100 }), null)
  assert.match(estimateProblem(RANGE, { direction: 'Erstattung', contains: 1160 }), /outside the Cockpit's 1076–1159 €/)
})

test('a notice is matched on its text alone', () => {
  const notice = 'Die Erstattung rechnen wir bisher nur für Angestellte.'
  assert.equal(estimateProblem(notice, { expectedText: notice }), null)
  assert.match(estimateProblem(RANGE, { expectedText: notice }), /expected estimate to contain/)
})

test('no direction, no amount, too small an amount', () => {
  assert.match(estimateProblem('Noch keine Angaben', {}), /refund or back-payment/)
  assert.match(estimateProblem('Voraussichtliche Erstattung', {}), /names no amount/)
  assert.match(estimateProblem(RANGE, { minAmount: 2000 }), /at least 2000 €/)
})
