import { selfEmploymentEnabled } from '../config/self-employment.js'
import { acceptsFieldCount, isBusinessJob, asCents, type Cents, type ProgressionClauseInput, exactCentsFromText, fieldUnit, isValidAnswer, majorText, type Answers, type StepId } from '@steuereule/core'
import type { InterviewAnswerRecord, InterviewValue } from './interview-answer.repository.js'

export const isAmountStep = (questionId: string) => fieldUnit('interview', questionId) === 'cent'
export const answerText = (value: InterviewValue) => typeof value === 'number' ? majorText(value) : value

/** Only the form boundary accepts text for monetary answers. */
export function answerFromText(questionId: string, value: string): InterviewValue {
  return isAmountStep(questionId) && value !== '' && value !== 'spaeter' ? exactCentsFromText(value) : value
}

export function acceptsAnswer(questionId: string, value: InterviewValue): boolean {
  if (typeof value === 'number') return acceptsFieldCount('interview', questionId, value)
  if (questionId === 'partner-job' && isBusinessJob(value) && !selfEmploymentEnabled()) return false
  if (isAmountStep(questionId) && value !== 'spaeter') return false
  return isValidAnswer(questionId as StepId, value)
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

/** Answer choices and income amounts stay separate. The last row of a key wins. */
export function incomeAnswers(rows: readonly InterviewAnswerRecord[]) {
  const values = Object.fromEntries(rows.map(row => [row.questionId, row.value]))
  const answers: Answers = Object.fromEntries(Object.entries(values).filter(([, value]) => typeof value === 'string'))
  const sideGross = values['nebenjob-brutto']
  return { answers, sideGross: typeof sideGross === 'number' ? sideGross : asCents(0), values }
}

/** A missing or postponed contribution adds nothing to an entered total. */
export function recordedCents(value: InterviewValue | undefined): Cents {
  return typeof value === 'number' ? value : asCents(0)
}

export function recordedProgressionClause(values: Readonly<Record<string, InterviewValue>>): ProgressionClauseInput<Cents> {
  const amount = values['lohnersatz-betrag']
  if (values.lohnersatz === 'Nein') return { kind: 'keine' }
  return values.lohnersatz === 'Ja' && typeof amount === 'number' && amount > 0
    ? { kind: 'lohnersatzleistungen', amount }
    : { kind: 'nicht-angegeben' }
}
