import { Inject, Injectable } from '@nestjs/common'
import { TAX_OFFICE_REPORT_KINDS, type TaxOfficeReport } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { ActivePrefillAuthorization, PrefillAuthorizationRecord, PrefillRepository } from './prefill.repository.js'

/** A year still being worked on (ADR-0039); every other state has been filed or settled. */
const OPEN_YEAR_STATUSES = ['entwurf', 'pruefung']

function reportFrom(content: string): TaxOfficeReport | null {
  const parsed = JSON.parse(content) as TaxOfficeReport
  return (TAX_OFFICE_REPORT_KINDS as readonly string[]).includes(parsed.kind) ? parsed : null
}

/** The encrypted client: the code and the reports are stored as ciphertext (ADR-0121 rules 5 and 10). */
@Injectable()
export class PrismaPrefillRepository implements PrefillRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findAuthorization(userId: string): Promise<PrefillAuthorizationRecord | null> {
    const row = await this.prisma.prefillAuthorization.findUnique({ where: { userId } })
    if (row === null || (row.status !== 'beantragt' && row.status !== 'aktiv')) return null
    return { status: row.status, requestedOn: row.requestedOn, code: row.code, activatedAt: row.activatedAt, lastRetrievedAt: row.lastRetrievedAt }
  }

  async saveAuthorization(userId: string, record: PrefillAuthorizationRecord): Promise<void> {
    await this.prisma.prefillAuthorization.upsert({ where: { userId }, create: { userId, ...record }, update: { ...record } })
  }

  async storeReports(userId: string, reports: readonly TaxOfficeReport[], retrievedAt: Date): Promise<string[]> {
    const stored = await this.prisma.prefillReport.findMany({ where: { userId, externalId: { in: reports.map((r) => r.id) } }, select: { externalId: true, version: true } })
    const versionOf = new Map(stored.map((row) => [row.externalId, row.version]))
    const changed = reports.filter((r) => (versionOf.get(r.id) ?? 0) < r.version)
    for (const report of changed) {
      const data = { taxYear: report.taxYear, kind: report.kind, version: report.version, content: JSON.stringify(report), retrievedAt }
      await this.prisma.prefillReport.upsert({ where: { userId_externalId: { userId, externalId: report.id } }, create: { userId, externalId: report.id, ...data }, update: data })
    }
    return changed.map((r) => r.id)
  }

  async listReports(userId: string, taxYear?: number): Promise<TaxOfficeReport[]> {
    const rows = await this.prisma.prefillReport.findMany({ where: { userId, ...(taxYear === undefined ? {} : { taxYear }) }, orderBy: [{ taxYear: 'desc' }, { externalId: 'asc' }], select: { content: true } })
    return rows.flatMap((row) => {
      const report = reportFrom(row.content)
      return report === null ? [] : [report]
    })
  }

  async closedYears(userId: string): Promise<number[]> {
    const rows = await this.prisma.taxYear.findMany({ where: { userId, status: { notIn: OPEN_YEAR_STATUSES } }, select: { taxYear: true } })
    return rows.map((row) => row.taxYear)
  }

  async listActiveAuthorizations(afterUserId: string | null, limit: number): Promise<ActivePrefillAuthorization[]> {
    return this.prisma.prefillAuthorization.findMany({
      where: { status: 'aktiv', code: { not: null }, ...(afterUserId === null ? {} : { userId: { gt: afterUserId } }) },
      orderBy: { userId: 'asc' },
      select: { userId: true, lastRetrievedAt: true },
      take: limit,
    })
  }

  async deleteAll(userId: string): Promise<void> {
    await this.prisma.prefillReport.deleteMany({ where: { userId } })
    await this.prisma.prefillAuthorization.deleteMany({ where: { userId } })
  }
}
