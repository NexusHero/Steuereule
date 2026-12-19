import { minorStorageEnabled } from '../prisma/tax-money.js'
import { Inject, Injectable } from '@nestjs/common'
import { decodeFilingPositions, filingInEuros, type FilingSnapshot } from '../common/filing-snapshot.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { FilingVersionRecord, FilingVersionRepository } from './filing-version.repository.js'

type Row = { id: string; userId: string; taxYear: number; number: number; filingType: string; submittedOn: string; positions: string }

export function encodeFilingPositions(positions: FilingSnapshot['positions'], estimateAtSubmission: FilingSnapshot['estimateAtSubmission']): string {
  const snapshot = { positions, estimateAtSubmission }
  return JSON.stringify(minorStorageEnabled() ? { unit: 'cent', ...snapshot } : filingInEuros(snapshot))
}

function toRecord(row: Row): FilingVersionRecord {
  return {
    versionId: row.id,
    userId: row.userId,
    taxYear: row.taxYear,
    number: row.number,
    filingType: row.filingType === 'zusammen' ? 'zusammen' : 'einzel',
    submittedOn: row.submittedOn,
    ...decodeFilingPositions(row.positions),
  }
}

@Injectable()
export class PrismaFilingVersionRepository implements FilingVersionRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findLatest(userId: string, taxYear: number): Promise<FilingVersionRecord | null> {
    const row = await this.prisma.filingVersion.findFirst({ where: { userId, taxYear }, orderBy: { number: 'desc' } })
    return row === null ? null : toRecord(row)
  }

  async listLatestForUser(userId: string): Promise<FilingVersionRecord[]> {
    const rows = await this.prisma.filingVersion.findMany({ where: { userId }, orderBy: [{ taxYear: 'asc' }, { number: 'desc' }] })
    const latest = new Map<number, Row>()
    for (const row of rows) if (!latest.has(row.taxYear)) latest.set(row.taxYear, row)
    return [...latest.values()].map(toRecord)
  }
}
