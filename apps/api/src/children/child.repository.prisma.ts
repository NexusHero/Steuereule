import type { Cents } from '@steuereule/core'
import type { Child } from '@prisma/client'
import { loadCents, storeCents } from '../prisma/tax-money.js'
import { Inject, Injectable } from '@nestjs/common'
import { partnerSourceFor } from '../common/read-audit.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { ChildDetails, ChildRecord, ChildRepository, CreateChildData } from './child.repository.js'

function toRecord(row: Child): ChildRecord {
  return {
    id: row.id,
    userId: row.userId,
    taxYear: row.taxYear,
    sequenceNumber: row.sequenceNumber,
    firstName: row.firstName,
    lastName: row.lastName,
    geburtsdatum: row.geburtsdatum,
    taxId: row.taxId,
    childBenefitClaimEur: loadCents(row.childBenefitClaimEur),
    kinship: row.kinship,
    kinshipB: row.kinshipB,
    familyBenefitsOffice: row.familyBenefitsOffice,
    domesticResidenceAllYear: row.domesticResidenceAllYear,
    otherParent: row.otherParent,
    otherParentName: row.otherParentName,
    otherParentBirthDate: row.otherParentBirthDate,
    otherParentAddress: row.otherParentAddress,
    otherParentKind: row.otherParentKind,
    otherParentDiedOn: row.otherParentDiedOn,
    registeredWithMeAllYear: row.registeredWithMeAllYear,
    childBenefitToMeAllYear: row.childBenefitToMeAllYear,
    healthBasicEur: loadCents(row.healthBasicEur),
    careEur: loadCents(row.careEur),
    swissFamilyAllowanceEur: loadCents(row.swissFamilyAllowanceEur),
    childcareEur: loadCents(row.childcareEur),
    childcareProvider: row.childcareProvider ?? null,
    childcareFrom: row.childcareFrom ?? null,
    childcareTo: row.childcareTo ?? null,
    swissFamilyAllowancePayer: row.swissFamilyAllowancePayer === 'A' || row.swissFamilyAllowancePayer === 'B' ? row.swissFamilyAllowancePayer : null,
    healthInsuranceAbroad: row.healthInsuranceAbroad ?? null,
  }
}

@Injectable()
export class PrismaChildRepository implements ChildRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async listForUserAndYear(userId: string, taxYear: number): Promise<ChildRecord[]> {
    const rows = await this.prisma.child.findMany({
      where: { userId, taxYear },
      orderBy: { sequenceNumber: 'asc' },
    })
    return rows.map(toRecord)
  }

  async listAllForUser(userId: string): Promise<ChildRecord[]> {
    const rows = await this.prisma.child.findMany({
      where: { userId },
      orderBy: [{ taxYear: 'asc' }, { sequenceNumber: 'asc' }],
    })
    return rows.map(toRecord)
  }

  create(userId: string, taxYear: number, data: CreateChildData): Promise<ChildRecord>
  create(userId: string, taxYear: number, data: CreateChildData, maxRows: number): Promise<ChildRecord | null>
  async create(userId: string, taxYear: number, data: CreateChildData, maxRows?: number): Promise<ChildRecord | null> {
    // The lock per account and year makes "count, then create" one step: without it, calls in parallel read the
    // same count, pass the same cap and take the same sequence number. It is released with the transaction.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`child-rows:${userId}:${taxYear}`}, 0))`
      const count = await tx.child.count({ where: { userId, taxYear } })
      if (maxRows !== undefined && count >= maxRows) return null
      const row = await tx.child.create({
        data: {
          userId,
          taxYear,
          sequenceNumber: count + 1,
          firstName: data.firstName,
          lastName: data.lastName,
          geburtsdatum: data.geburtsdatum,
          taxId: data.taxId ?? null,
          childBenefitClaimEur: storeCents(data.childBenefitClaimEur ?? null),
          kinship: data.kinship ?? null,
          kinshipB: data.kinshipB ?? null,
          familyBenefitsOffice: data.familyBenefitsOffice ?? null,
          domesticResidenceAllYear: data.domesticResidenceAllYear ?? null,
          otherParent: data.otherParent ?? null,
          otherParentName: data.otherParentName ?? null,
          otherParentBirthDate: data.otherParentBirthDate ?? null,
          otherParentAddress: data.otherParentAddress ?? null,
          otherParentKind: data.otherParentKind ?? null,
          otherParentDiedOn: data.otherParentDiedOn ?? null,
          registeredWithMeAllYear: data.registeredWithMeAllYear ?? null,
          childBenefitToMeAllYear: data.childBenefitToMeAllYear ?? null,
          healthBasicEur: storeCents(data.healthBasicEur ?? null),
          careEur: storeCents(data.careEur ?? null),
          swissFamilyAllowanceEur: storeCents(data.swissFamilyAllowanceEur ?? null),
          childcareEur: storeCents(data.childcareEur ?? null),
          childcareProvider: data.childcareProvider ?? null,
          childcareFrom: data.childcareFrom ?? null,
          childcareTo: data.childcareTo ?? null,
          swissFamilyAllowancePayer: data.swissFamilyAllowancePayer ?? null,
          healthInsuranceAbroad: data.healthInsuranceAbroad ?? null,
        },
      })
      await tx.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'kind', source: partnerSourceFor(userId) } })
      return toRecord(row)
    })
  }

  async update(
    userId: string,
    taxYear: number,
    id: string,
    data: {
      firstName?: string
      lastName?: string
      geburtsdatum?: string
      taxId?: string | null
      childBenefitClaimEur?: Cents | null
    } & Partial<ChildDetails>,
  ): Promise<ChildRecord | null> {
    const existing = await this.prisma.child.findFirst({ where: { id, userId, taxYear } })
    if (existing === null) return null

    // Prisma field names (the @map'ped column names are the database's business, #423).
    const updateData: Record<string, string | boolean | null> = {}
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) updateData[key] = typeof value === 'number' ? storeCents(value) : value
    }

    const [row] = await this.prisma.$transaction([
      this.prisma.child.update({ where: { id }, data: updateData }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'kind', source: partnerSourceFor(userId) },
      }),
    ])
    return toRecord(row)
  }

  async delete(userId: string, taxYear: number, id: string): Promise<boolean> {
    const existing = await this.prisma.child.findFirst({ where: { id, userId, taxYear } })
    if (existing === null) return false

    await this.prisma.$transaction([
      this.prisma.child.delete({ where: { id } }),
      // The child's markings and proposals go with it (API-21): whoever deletes it — the mask, the household,
      // the owl's undo, the assistant — an unconfirmed value of a child that is gone must not block the printout.
      this.prisma.marking.deleteMany({ where: { userId, taxYear, itemKey: { startsWith: `kind:${id}.` } } }),
      this.prisma.taxDataAccessLog.create({
        data: { userId, action: 'WRITE', resource: 'kind', source: partnerSourceFor(userId) },
      }),
    ])
    return true
  }
}
