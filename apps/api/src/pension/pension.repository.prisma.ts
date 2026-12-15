import { Inject, Injectable } from '@nestjs/common'
import { loadOptionalCents, storeCents } from '../prisma/tax-money.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { PensionEntry, PensionRecord, PensionRepository } from './pension.repository.js'

function toRecord(row: {
  userId: string
  taxYear: number
  rentenart: string | null
  jahresbetrag: string | null
  rentenbeginnJahr: string | null
  rentenfreibetrag: string | null
  alterBeiRentenbeginn: string | null
}): PensionRecord {
  return {
    userId: row.userId,
    taxYear: row.taxYear,
    rentenart: row.rentenart,
    jahresbetrag: loadOptionalCents(row.jahresbetrag),
    rentenbeginnJahr: row.rentenbeginnJahr,
    rentenfreibetrag: loadOptionalCents(row.rentenfreibetrag),
    alterBeiRentenbeginn: row.alterBeiRentenbeginn,
  }
}

function fieldData([field, value]: PensionEntry) {
  if (field === 'jahresbetrag' || field === 'rentenfreibetrag') return { [field]: storeCents(value) }
  return { [field]: value }
}

@Injectable()
export class PrismaPensionRepository implements PensionRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findForUserAndYear(userId: string, taxYear: number): Promise<PensionRecord | null> {
    const row = await this.prisma.pension.findUnique({ where: { userId_taxYear: { userId, taxYear } } })
    return row === null ? null : toRecord(row)
  }

  async listForUserAndYears(userId: string, taxYears: readonly number[]): Promise<PensionRecord[]> {
    if (taxYears.length === 0) return []
    const rows = await this.prisma.pension.findMany({ where: { userId, taxYear: { in: [...taxYears] } } })
    return rows.map(toRecord)
  }

  async setField(userId: string, taxYear: number, ...entry: PensionEntry): Promise<PensionRecord> {
    const [row] = await this.prisma.$transaction([
      this.prisma.pension.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, rentenart: null, jahresbetrag: null, rentenbeginnJahr: null, alterBeiRentenbeginn: null, ...fieldData(entry) },
        update: fieldData(entry),
      }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'rente' },
      }),
    ])
    return toRecord(row)
  }

  async setPensionKind(userId: string, taxYear: number, kind: string | null): Promise<PensionRecord> {
    const [row] = await this.prisma.$transaction([
      this.prisma.pension.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, rentenart: kind, jahresbetrag: null, rentenbeginnJahr: null, alterBeiRentenbeginn: null },
        update: { rentenart: kind },
      }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'rente' },
      }),
    ])
    return toRecord(row)
  }
}
