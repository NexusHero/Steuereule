import { alreadyTakenOver } from '../../src/takeover/year-takeover.repository.js'
import type { TaxYearRolloverRecord, TaxYearRolloverRepository } from '../../src/takeover/year-takeover.repository.js'

export class FakeYearTakeoverRepository implements TaxYearRolloverRepository {
  private records: TaxYearRolloverRecord[] = []

  async findForUserAndYear(userId: string, taxYear: number): Promise<TaxYearRolloverRecord | null> {
    const found = this.records.find((r) => r.userId === userId && r.taxYear === taxYear)
    return found ? { ...found } : null
  }

  async record(userId: string, taxYear: number, lastYear: number): Promise<TaxYearRolloverRecord> {
    // Checked and inserted in one step, as the database's unique index (userId, steuerjahr) does.
    if (this.records.some((r) => r.userId === userId && r.taxYear === taxYear)) throw alreadyTakenOver()
    const created: TaxYearRolloverRecord = {
      id: `ju-${this.records.length + 1}`,
      userId,
      taxYear,
      lastYear,
      createdAt: new Date(),
    }
    this.records.push(created)
    return { ...created }
  }

  async deleteForUser(userId: string): Promise<number> {
    const before = this.records.length
    this.records = this.records.filter((r) => r.userId !== userId)
    return before - this.records.length
  }

  async listForUser(userId: string): Promise<TaxYearRolloverRecord[]> {
    return this.records.filter((r) => r.userId === userId).map((r) => ({ ...r }))
  }
}
