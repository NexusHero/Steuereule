import type { Cents } from '@steuereule/core'

export type InterviewValue = string | Cents

export interface InterviewAnswerRecord {
  readonly updatedAt?: Date
  questionId: string
  value: InterviewValue
}

export interface WriteAnswerParams {
  userId: string
  taxYear: number
  questionId: string
  value: InterviewValue
  openItems: number
}

export const INTERVIEW_ANSWER_REPOSITORY = Symbol('INTERVIEW_ANSWER_REPOSITORY')

/** The persistence seam for InterviewAnswer. */
export interface InterviewAnswerRepository {
  findAllForUserAndYear(userId: string, taxYear: number): Promise<InterviewAnswerRecord[]>
  write(params: WriteAnswerParams): Promise<void>
}
