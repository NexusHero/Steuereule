import type { WageTaxAllowanceRecordInput, WageTaxAllowanceRecordRow, WageTaxAllowanceRepository } from '../../src/wage-tax-allowance/wage-tax-allowance.repository.js'

export class FakeWageTaxAllowanceRepository implements WageTaxAllowanceRepository {
  private rows: WageTaxAllowanceRecordRow[] = []

  async findCovering(userId: string, taxYear: number): Promise<WageTaxAllowanceRecordRow | null> {
    const covering = this.rows
      .filter((row) => row.userId === userId && row.taxYear <= taxYear && row.validThroughYear >= taxYear)
      .sort((a, b) => b.taxYear - a.taxYear)
    return covering[0] ? { ...covering[0] } : null
  }

  async upsert(userId: string, input: WageTaxAllowanceRecordInput): Promise<WageTaxAllowanceRecordRow> {
    this.rows = this.rows.filter((row) => !(row.userId === userId && row.taxYear === input.taxYear))
    const row: WageTaxAllowanceRecordRow = { id: `lf-${this.rows.length + 1}`, userId, ...input, createdAt: new Date() }
    this.rows.push(row)
    return { ...row }
  }

  async remove(userId: string, taxYear: number): Promise<boolean> {
    const before = this.rows.length
    this.rows = this.rows.filter((row) => !(row.userId === userId && row.taxYear === taxYear))
    return this.rows.length < before
  }
}
