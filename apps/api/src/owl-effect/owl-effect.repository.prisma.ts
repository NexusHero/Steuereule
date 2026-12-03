import { Inject, Injectable } from '@nestjs/common'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { OwlEffectRecord, OwlEffectRepository } from './owl-effect.repository.js'

@Injectable()
export class PrismaOwlEffectRepository implements OwlEffectRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async append(records: readonly OwlEffectRecord[]): Promise<void> {
    for (const r of records) {
      await this.prisma.owlEffect.create({ data: { userId: r.userId, taxYear: r.taxYear, fieldKey: r.fieldKey, effectEur: String(r.effectEur), confirmedOn: r.confirmedOn } })
    }
  }

  async listForUser(userId: string): Promise<readonly OwlEffectRecord[]> {
    const rows = await this.prisma.owlEffect.findMany({ where: { userId }, orderBy: [{ confirmedOn: 'asc' }, { createdAt: 'asc' }] })
    return rows.map((row) => ({ userId: row.userId, taxYear: row.taxYear, fieldKey: row.fieldKey, effectEur: Number(row.effectEur), confirmedOn: row.confirmedOn }))
  }
}
