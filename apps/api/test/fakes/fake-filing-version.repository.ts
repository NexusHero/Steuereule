import { centsFromEuro, filingInCents, type AssessmentPositionValues, type Range } from '@steuereule/core'
// In-memory fake of the frozen filing versions (ADR-0098 §8): latest version per (userId, year).
import type { FilingVersionRecord, FilingVersionRepository } from '../../src/assessment/filing-version.repository.js'

export class FakeFilingVersionRepository implements FilingVersionRepository {
  private readonly rows: FilingVersionRecord[] = []

  seed(record: FilingVersionRecord): void {
    this.rows.push(record)
  }

  seedEuros(record: Omit<FilingVersionRecord, 'positions' | 'estimateAtSubmission'> & { positions: AssessmentPositionValues; estimateAtSubmission: Range | null }): void {
    const { taxYear, filingType, positions, estimateAtSubmission: range } = record
    this.seed({
      ...record,
      positions: filingInCents({ year: taxYear, filingType, positions }).positions,
      estimateAtSubmission: range && { from: centsFromEuro(range.from), to: centsFromEuro(range.to) },
    })
  }

  async removeLatest(userId: string, taxYear: number): Promise<void> {
    const latest = await this.findLatest(userId, taxYear)
    if (latest) this.rows.splice(this.rows.indexOf(latest), 1)
  }

  removeYear(userId: string, taxYear: number): void {
    for (let i = this.rows.length - 1; i >= 0; i--) if (this.rows[i]!.userId === userId && this.rows[i]!.taxYear === taxYear) this.rows.splice(i, 1)
  }

  findLatest(userId: string, taxYear: number): Promise<FilingVersionRecord | null> {
    const own = this.rows.filter((r) => r.userId === userId && r.taxYear === taxYear).sort((a, b) => b.number - a.number)
    return Promise.resolve(own[0] ?? null)
  }

  async listLatestForUser(userId: string): Promise<FilingVersionRecord[]> {
    const years = [...new Set(this.rows.filter((r) => r.userId === userId).map((r) => r.taxYear))].sort((a, b) => a - b)
    return (await Promise.all(years.map((y) => this.findLatest(userId, y)))).filter((r): r is FilingVersionRecord => r !== null)
  }
}
