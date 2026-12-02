import { Inject, Injectable } from '@nestjs/common'
import type { WageTaxAllowanceFilingObligation } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { WageTaxAllowanceRecordInput, WageTaxAllowanceRecordRow, WageTaxAllowanceRepository } from './wage-tax-allowance.repository.js'

const FILING_VALUES: readonly WageTaxAllowanceFilingObligation[] = ['ja', 'nein', 'unklar']

function toRow(row: { id: string; userId: string; taxYear: number; validThroughYear: number; mandatoryFiling: string; appliedOn: string; createdAt: Date }): WageTaxAllowanceRecordRow {
  // Only the service writes the column, with one of the three values; anything else reads as not known.
  const mandatoryFiling = FILING_VALUES.find((value) => value === row.mandatoryFiling) ?? 'unklar'
  return { ...row, mandatoryFiling }
}

@Injectable()
export class PrismaWageTaxAllowanceRepository implements WageTaxAllowanceRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findCovering(userId: string, taxYear: number): Promise<WageTaxAllowanceRecordRow | null> {
    const row = await this.prisma.wageTaxAllowanceRecord.findFirst({
      where: { userId, taxYear: { lte: taxYear }, validThroughYear: { gte: taxYear } },
      orderBy: { taxYear: 'desc' },
    })
    return row === null ? null : toRow(row)
  }

  async upsert(userId: string, input: WageTaxAllowanceRecordInput): Promise<WageTaxAllowanceRecordRow> {
    const row = await this.prisma.wageTaxAllowanceRecord.upsert({
      where: { userId_taxYear: { userId, taxYear: input.taxYear } },
      create: { userId, ...input },
      update: { validThroughYear: input.validThroughYear, mandatoryFiling: input.mandatoryFiling, appliedOn: input.appliedOn },
    })
    return toRow(row)
  }

  async remove(userId: string, taxYear: number): Promise<boolean> {
    const result = await this.prisma.wageTaxAllowanceRecord.deleteMany({ where: { userId, taxYear } })
    return result.count > 0
  }
}
