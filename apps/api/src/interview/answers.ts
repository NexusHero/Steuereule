import { exactCentsFromText, fieldUnit, isValidAnswer, majorText, type Answers, type StepId } from '@steuereule/core'
import type { InterviewAnswerRecord, InterviewValue } from './interview-answer.repository.js'

export const isAmountStep = (questionId: string) => fieldUnit('interview', questionId) === 'cent'
export const answerText = (value: InterviewValue) => typeof value === 'number' ? majorText(value) : value

/** Only the form boundary accepts text for monetary answers. */
export function answerFromText(questionId: string, value: string): InterviewValue {
  return isAmountStep(questionId) && value !== '' && value !== 'spaeter' ? exactCentsFromText(value) : value
}

export function acceptsAnswer(questionId: string, value: InterviewValue): boolean {
  const numeric = typeof value === 'number'
  if (numeric && !Number.isSafeInteger(value)) return false
  if (numeric !== (isAmountStep(questionId) && value !== 'spaeter')) return false
  return isValidAnswer(questionId as StepId, answerText(value))
}

export function formAnswers(values: Readonly<Record<string, InterviewValue>>): Answers {
  return Object.fromEntries(Object.entries(values).map(([id, value]) => [id, answerText(value)]))
}

/**
 * The answers of a user as one object. `Object.fromEntries` defines each key as an own data property, so a stored
 * `__proto__` stays an own key (an assignment would hit the prototype setter and drop it) and nothing reaches the prototype.
 * The last row of a key wins.
 */
export function answersFrom(rows: readonly InterviewAnswerRecord[]): Answers & Record<string, string> {
  return Object.fromEntries(rows.map((row) => [row.questionId, answerText(row.value)]))
}
