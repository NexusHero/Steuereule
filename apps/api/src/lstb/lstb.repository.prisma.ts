import { Inject, Injectable } from '@nestjs/common'
import { loadCents, storeCents } from '../prisma/tax-money.js'
import type { Cents, WageCell, WageTaxCertificateFieldId } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { LstbLinePatch, WageTaxCertificateChurchTax, WageTaxCertificateRecord, WageTaxCertificateRepository } from './lstb.repository.js'

function readCell(value: string | null): WageCell {
  return value === 'unklar' ? value : loadCents(value)
}

function toRecord(row: {
  userId: string
  taxYear: number
  bruttoarbeitslohn: string | null
  lohnsteuer: string | null
  sozialversicherung: string | null
  kirchensteuer?: string | null
  kirchensteuerEhegatte?: string | null
  zuschuesseKvPv?: string | null
  rvArbeitnehmer?: string | null
  rvArbeitgeber?: string | null
  kvArbeitnehmer?: string | null
  pvArbeitnehmer?: string | null
  avArbeitnehmer?: string | null
  zuschussPv?: string | null
  solidaritaetszuschlag?: string | null
  arbeitgeber?: string | null
  wageColumns?: string | null
}): WageTaxCertificateRecord {
  return {
    userId: row.userId,
    taxYear: row.taxYear,
    bruttoarbeitslohn: readCell(row.bruttoarbeitslohn),
    lohnsteuer: readCell(row.lohnsteuer),
    sozialversicherung: readCell(row.sozialversicherung),
    kirchensteuer: loadCents(row.kirchensteuer),
    kirchensteuerEhegatte: loadCents(row.kirchensteuerEhegatte),
    zuschuesseKvPv: loadCents(row.zuschuesseKvPv),
    rvArbeitnehmer: loadCents(row.rvArbeitnehmer),
    rvArbeitgeber: loadCents(row.rvArbeitgeber),
    kvArbeitnehmer: loadCents(row.kvArbeitnehmer),
    pvArbeitnehmer: loadCents(row.pvArbeitnehmer),
    avArbeitnehmer: loadCents(row.avArbeitnehmer),
    zuschussPv: loadCents(row.zuschussPv),
    solidaritaetszuschlag: loadCents(row.solidaritaetszuschlag),
    arbeitgeber: row.arbeitgeber ?? null,
    wageColumns: row.wageColumns ?? null,
  }
}

function fieldData(
  field: WageTaxCertificateFieldId,
  value: string | null,
): { bruttoarbeitslohn?: string | null; lohnsteuer?: string | null; sozialversicherung?: string | null } {
  switch (field) {
    case 'bruttoarbeitslohn':
      return { bruttoarbeitslohn: value }
    case 'lohnsteuer':
      return { lohnsteuer: value }
    case 'sozialversicherung':
      return { sozialversicherung: value }
  }
}

@Injectable()
export class PrismaLstbRepository implements WageTaxCertificateRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findForUserAndYear(userId: string, taxYear: number): Promise<WageTaxCertificateRecord | null> {
    const row = await this.prisma.lstb.findUnique({ where: { userId_taxYear: { userId, taxYear } } })
    return row === null ? null : toRecord(row)
  }

  async setField(userId: string, taxYear: number, field: WageTaxCertificateFieldId, value: WageCell): Promise<WageTaxCertificateRecord> {
    const [row] = await this.prisma.$transaction([
      this.prisma.lstb.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, ...fieldData(field, storeCents(value)) },
        update: fieldData(field, storeCents(value)),
      }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'lstb' },
      }),
    ])
    return toRecord(row)
  }

  async setEmployer(userId: string, taxYear: number, arbeitgeber: string | null): Promise<WageTaxCertificateRecord> {
    const [row] = await this.prisma.$transaction([
      this.prisma.lstb.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, arbeitgeber },
        update: { arbeitgeber },
      }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'lstb' } }),
    ])
    return toRecord(row)
  }

  async setSubsidies(userId: string, taxYear: number, amount: Cents | null): Promise<WageTaxCertificateRecord> {
    const zuschuesseKvPv = storeCents(amount)
    const [row] = await this.prisma.$transaction([
      this.prisma.lstb.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, zuschuesseKvPv },
        update: { zuschuesseKvPv },
      }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'lstb' } }),
    ])
    return toRecord(row)
  }

  async setLines(userId: string, taxYear: number, patch: LstbLinePatch): Promise<WageTaxCertificateRecord> {
    const lines = Object.fromEntries(Object.entries(patch).map(([field, value]) => [
      field, field === 'wageColumns' ? value : storeCents(patch[field as Exclude<keyof LstbLinePatch, 'wageColumns'>] ?? null),
    ]))
    const [row] = await this.prisma.$transaction([
      this.prisma.lstb.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, ...lines },
        update: lines,
      }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'lstb' } }),
    ])
    return toRecord(row)
  }

  async setChurchTax(userId: string, taxYear: number, values: WageTaxCertificateChurchTax): Promise<WageTaxCertificateRecord> {
    const data = { kirchensteuer: storeCents(values.kirchensteuer), kirchensteuerEhegatte: storeCents(values.kirchensteuerEhegatte) }
    const [row] = await this.prisma.$transaction([
      this.prisma.lstb.upsert({
        where: { userId_taxYear: { userId, taxYear } },
        create: { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null, ...data },
        update: data,
      }),
      this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'lstb' } }),
    ])
    return toRecord(row)
  }
}
