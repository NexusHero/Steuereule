import { asCents, interviewEurosFromCents, QUESTIONS, type EntryStepId } from '@steuereule/core'
import { parseGermanCents } from './germanNumber'
import { integerFrom } from './integer'
import type { CommittedAmount } from './amountField'

/** One parser for the interview and the individual topic dialog. */
export function interviewNumber(id: EntryStepId, text: string): CommittedAmount {
  if (!text.trim()) return null
  const form = QUESTIONS[id].form
  if (form.kind === 'enum') return 'unreadable'
  const value = form.money ? parseGermanCents(text) : integerFrom(text)
  if (value === null || !Number.isSafeInteger(value) || value > form.max * (form.money ? 100 : 1)) return 'unreadable'
  const result = form.money ? interviewEurosFromCents(id, asCents(value)) : value
  return result < form.min ? 'unreadable' : result
}

/** Preview the whole-euro line while the user can still check the original amount. */
export function roundedInterviewAmount(text: string, value: CommittedAmount): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null
  const cents = parseGermanCents(text)
  return cents !== null && cents % 100 !== 0 ? value : null
}
