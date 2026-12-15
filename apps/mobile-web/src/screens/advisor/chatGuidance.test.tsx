import { expect, it } from 'vitest'
import { chatGuidance } from './chatGuidance'

it.each(['Können wir die Fahrtkosten absetzen?', 'Can we deduct travel costs?', 'Ich habe Belege.'])('does not open a workflow for %s', message => {
  expect(chatGuidance(message)).toEqual({ household: false, business: false, documents: false })
})

it('offers the relevant action for a structured result without a trigger phrase', () => {
  expect(chatGuidance('OK', { printoutGapsAsked: ['ehegatte'] }).household).toBe(true)
  expect(chatGuidance('OK', { thoughtSteps: [{ kind: 'tool', tool: 'stage_booking_draft', label: 'Draft' }] }).business).toBe(true)
})

it.each(['My spouse works in Basel.', 'Person B ist angestellt.'])('recognises a partner in %s', message => {
  expect(chatGuidance(message).household).toBe(true)
})

it('offers the two other entry points in both languages', () => {
  for (const text of ['Ich bin selbständig.', 'I am self-employed.']) expect(chatGuidance(text).business).toBe(true)
  for (const text of ['Sind die Belege vollständig?', 'Check my receipts.']) expect(chatGuidance(text).documents).toBe(true)
})
