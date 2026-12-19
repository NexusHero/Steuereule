import { loadOptionalCents, storeCents } from '../prisma/tax-money.js'
import type { Capital } from '@prisma/client'
import { Inject, Injectable } from '@nestjs/common'
import { aggregateCertificates, CAPITAL_FIELDS, type CapitalFieldId } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { guardAnnualEdit } from './capital.repository.js'
import type { CapitalCell, CapitalRecord, CapitalRepository, CapitalOwner } from './capital.repository.js'

import { readCertificates } from '../prisma/certificate-money.js'

function toRecord(row: Capital): CapitalRecord {
  const record: CapitalRecord = {
    userId: row.userId,
    taxYear: row.taxYear,
    kapitalertraege: loadOptionalCents(row.kapitalertraege),
    sparerPauschbetrag: loadOptionalCents(row.sparerPauschbetrag),
    kapitalertragsteuer: loadOptionalCents(row.kapitalertragsteuer),
    solidaritaetszuschlag: loadOptionalCents(row.solidaritaetszuschlag),
    kirchensteuer: loadOptionalCents(row.kirchensteuer),
    inhaber: (row.inhaber ?? null) as CapitalOwner | null,
  }
  if (row.certificates) {
    const rows = readCertificates(row.certificates)
    const totals = aggregateCertificates(rows)!
    const owner = rows.every(r => r.inhaber === rows[0]?.inhaber) ? rows[0]?.inhaber : null
    if (!rows.length || record.inhaber !== owner || CAPITAL_FIELDS.some(field => totals.total[field] !== record[field])) {
      throw new Error('Capital register diverges from annual totals')
    }
    record.certificates = rows
  }
  return record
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

  async replaceCertificates(record: CapitalRecord): Promise<CapitalRecord> {
    const { userId, taxYear, certificates } = record
    const values = {
      certificates: certificates?.length ? JSON.stringify({ unit: 'cent', rows: certificates }) : null,
      inhaber: record.inhaber ?? null,
      kapitalertraege: storeCents(record.kapitalertraege),
      sparerPauschbetrag: storeCents(record.sparerPauschbetrag),
      kapitalertragsteuer: storeCents(record.kapitalertragsteuer),
      solidaritaetszuschlag: storeCents(record.solidaritaetszuschlag),
      kirchensteuer: storeCents(record.kirchensteuer),
    }
    const [row] = await this.prisma.$transaction([
      this.prisma.capital.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, ...values }, update: values,
      }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'kapital' } }),
    ])
    return toRecord(row)
  }

  async setField(userId: string, taxYear: number, field: CapitalFieldId, value: CapitalCell): Promise<CapitalRecord> {
    guardAnnualEdit(await this.findForUserAndYear(userId, taxYear))
    const [row] = await this.prisma.$transaction([
      this.prisma.capital.upsert({
        where: { userId_taxYear: { userId, taxYear }, certificates: null },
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
    guardAnnualEdit(await this.findForUserAndYear(userId, taxYear))
    const row = await this.prisma.capital.upsert({
      where: { userId_taxYear: { userId, taxYear }, certificates: null },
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
