import { Inject, Injectable } from '@nestjs/common'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { PrepaymentAmounts, PrepaymentNoticeRecord, PrepaymentNoticeRepository } from './prepayment-notice.repository.js'

interface Row {
  readonly userId: string
  readonly taxYear: number
  readonly noticeDate: string | null
  readonly amountMarch: string | null
  readonly amountJune: string | null
  readonly amountSeptember: string | null
  readonly amountDecember: string | null
}

const amount = (stored: string | null): number | null => (stored === null ? null : Number(stored))
const stored = (eur: number | null): string | null => (eur === null ? null : String(eur))

function toRecord(row: Row): PrepaymentNoticeRecord {
  return {
    userId: row.userId,
    taxYear: row.taxYear,
    noticeDate: row.noticeDate,
    amountsEur: [amount(row.amountMarch), amount(row.amountJune), amount(row.amountSeptember), amount(row.amountDecember)],
  }
}

function columns(noticeDate: string | null, [march, june, september, december]: PrepaymentAmounts) {
  return { noticeDate, amountMarch: stored(march), amountJune: stored(june), amountSeptember: stored(september), amountDecember: stored(december) }
}

@Injectable()
export class PrismaPrepaymentNoticeRepository implements PrepaymentNoticeRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async find(userId: string, taxYear: number): Promise<PrepaymentNoticeRecord | null> {
    const row = await this.prisma.prepaymentNotice.findUnique({ where: { userId_taxYear: { userId, taxYear } } })
    return row === null ? null : toRecord(row)
  }

  async save(record: PrepaymentNoticeRecord): Promise<PrepaymentNoticeRecord> {
    const { userId, taxYear } = record
    const data = columns(record.noticeDate, record.amountsEur)
    const [row] = await this.prisma.$transaction([
      this.prisma.prepaymentNotice.upsert({ where: { userId_taxYear: { userId, taxYear } }, create: { userId, taxYear, ...data }, update: data }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'vorauszahlungsbescheid' } }),
    ])
    return toRecord(row)
  }
}
