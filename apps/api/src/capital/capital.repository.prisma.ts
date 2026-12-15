import { loadOptionalCents, storeCents } from '../prisma/tax-money.js'
import type { Capital } from '@prisma/client'
import { Inject, Injectable } from '@nestjs/common'
import type { CapitalFieldId } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { CapitalCell, CapitalRecord, CapitalRepository, CapitalOwner } from './capital.repository.js'

function toRecord(row: Capital): CapitalRecord {
  return {
    userId: row.userId,
    taxYear: row.taxYear,
    kapitalertraege: loadOptionalCents(row.kapitalertraege),
    sparerPauschbetrag: loadOptionalCents(row.sparerPauschbetrag),
    kapitalertragsteuer: loadOptionalCents(row.kapitalertragsteuer),
    solidaritaetszuschlag: loadOptionalCents(row.solidaritaetszuschlag),
    kirchensteuer: loadOptionalCents(row.kirchensteuer),
    inhaber: (row.inhaber ?? null) as CapitalOwner | null,
  }
}

@Injectable()
export class PrismaCapitalRepository implements CapitalRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findForUserAndYear(userId: string, taxYear: number): Promise<CapitalRecord | null> {
    const row = await this.prisma.capital.findUnique({ where: { userId_taxYear: { userId, taxYear } } })
    return row === null ? null : toRecord(row)
  }

  async listForUserAndYears(userId: string, taxYears: readonly number[]): Promise<CapitalRecord[]> {
    if (taxYears.length === 0) return []
    const rows = await this.prisma.capital.findMany({ where: { userId, taxYear: { in: [...taxYears] } } })
    return rows.map(toRecord)
  }

  async setField(userId: string, taxYear: number, field: CapitalFieldId, value: CapitalCell): Promise<CapitalRecord> {
    const [row] = await this.prisma.$transaction([
      this.prisma.capital.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, ...fieldData(field, storeCents(value)) },
        update: fieldData(field, storeCents(value)),
      }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'kapital' },
      }),
    ])
    return toRecord(row)
  }

  async setOwner(userId: string, taxYear: number, inhaber: CapitalOwner): Promise<CapitalRecord> {
    const row = await this.prisma.capital.upsert({
      where: { userId_taxYear: { userId, taxYear } },
      create: { userId, taxYear, inhaber },
      update: { inhaber },
    })
    return toRecord(row)
  }
}

function fieldData(field: CapitalFieldId, value: string | null): Partial<Record<CapitalFieldId, string | null>> {
  switch (field) {
    case 'kapitalertraege':
      return { kapitalertraege: value }
    case 'sparerPauschbetrag':
      return { sparerPauschbetrag: value }
    case 'kapitalertragsteuer':
      return { kapitalertragsteuer: value }
    case 'solidaritaetszuschlag':
      return { solidaritaetszuschlag: value }
    case 'kirchensteuer':
      return { kirchensteuer: value }
  }
}
