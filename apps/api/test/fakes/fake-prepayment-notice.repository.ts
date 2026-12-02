// In-memory fake of the notice on prepayments: one row per (userId, year), the whole notice per save (ADR-0004).
import type { PrepaymentNoticeRecord, PrepaymentNoticeRepository } from '../../src/prepayment/prepayment-notice.repository.js'

export class FakePrepaymentNoticeRepository implements PrepaymentNoticeRepository {
  private readonly store = new Map<string, PrepaymentNoticeRecord>()

  find(userId: string, taxYear: number): Promise<PrepaymentNoticeRecord | null> {
    return Promise.resolve(this.store.get(`${userId}::${taxYear}`) ?? null)
  }

  save(record: PrepaymentNoticeRecord): Promise<PrepaymentNoticeRecord> {
    this.store.set(`${record.userId}::${record.taxYear}`, record)
    return Promise.resolve(record)
  }
}
