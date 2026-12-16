// In-memory fake keyed by `${userId}::${steuerjahr}` — mirrors FakeTaxYearRepository's
// approach so round-trip and cross-user/cross-year isolation are genuinely exercised,
// not just echoed back (ADR-0004). `write()` mirrors the real repository's contract
// (idempotent upsert on questionId) without a database.
import { answerFromText } from '../../src/interview/answers.js'
import type { InterviewValue, InterviewAnswerRecord, InterviewAnswerRepository, WriteAnswerParams } from '../../src/interview/interview-answer.repository.js'

function key(userId: string, taxYear: number): string {
  return `${userId}::${taxYear}`
}

export class FakeInterviewAnswerRepository implements InterviewAnswerRepository {
  private readonly store = new Map<string, Map<string, InterviewValue>>()
  /** Every write() call in order — lets a test assert "no row created" precisely. */
  readonly writes: WriteAnswerParams[] = []

  findAllForUserAndYear(userId: string, taxYear: number): Promise<InterviewAnswerRecord[]> {
    const rows = this.store.get(key(userId, taxYear))
    if (!rows) return Promise.resolve([])
    return Promise.resolve([...rows.entries()].map(([questionId, value]) => ({ questionId, value })))
  }

  write(params: WriteAnswerParams): Promise<void> {
    this.writes.push(params)
    const k = key(params.userId, params.taxYear)
    const rows = this.store.get(k) ?? new Map<string, InterviewValue>()
    if (params.value === '') {
      rows.delete(params.questionId)
    } else {
      rows.set(params.questionId, params.value)
    }
    this.store.set(k, rows)
    return Promise.resolve()
  }

  /** Test seam: seed answers directly, bypassing write()'s admission side-effects. */
  seed(userId: string, taxYear: number, answers: Record<string, string>): void {
    const rows = this.store.get(key(userId, taxYear)) ?? new Map<string, InterviewValue>()
    for (const [questionId, value] of Object.entries(answers)) rows.set(questionId, answerFromText(questionId, value))
    this.store.set(key(userId, taxYear), rows)
  }

  recordCount(): number {
    let count = 0
    for (const rows of this.store.values()) count += rows.size
    return count
  }
}
