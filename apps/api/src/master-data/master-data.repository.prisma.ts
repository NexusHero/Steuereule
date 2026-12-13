import { Inject, Injectable } from '@nestjs/common'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { ConflictError } from '../common/domain-error.js'
import { MASTER_DATA_FIELDS, type MasterDataRecord, type MasterDataRepository } from './master-data.repository.js'

function toRecord(row: MasterDataRecord): MasterDataRecord {
  const record = { updatedAt: row.updatedAt, religionEinwilligungAm: row.religionEinwilligungAm, kirchensteuerpflichtig: row.kirchensteuerpflichtig ?? null } as MasterDataRecord
  for (const field of MASTER_DATA_FIELDS) record[field] = row[field]
  return record
}

@Injectable()
export class PrismaMasterDataRepository implements MasterDataRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async findByUserId(userId: string): Promise<MasterDataRecord | null> {
    const row = await this.prisma.masterData.findUnique({ where: { userId } })
    return row === null ? null : toRecord(row)
  }

  async save(userId: string, record: MasterDataRecord, expected?: Date | null): Promise<MasterDataRecord> {
    const { updatedAt, ...fields } = record
    const base = expected === undefined ? updatedAt : expected
    // A millisecond timestamp must advance even for two writes within a single clock tick.
    const data = { ...fields, updatedAt: new Date(Math.max(Date.now(), (base?.getTime() ?? 0) + 1)) }
    const write = base === null
      ? this.prisma.masterData.create({ data: { userId, ...data } })
      : base
        ? this.prisma.masterData.update({ where: { userId, updatedAt: base }, data })
        : this.prisma.masterData.upsert({ where: { userId }, create: { userId, ...data }, update: data })
    try {
      const [row] = await this.prisma.$transaction([
        write,
        this.prisma.taxDataAccessLog.create({ data: { userId, action: 'WRITE', resource: 'stammdaten' } }),
      ])
      return toRecord(row)
    } catch (error) {
      // The checked write and its audit row either both succeed or both roll back.
      if (error instanceof Error && 'code' in error &&
        ((base === null && error.code === 'P2002') || (base && error.code === 'P2025'))) {
        throw new ConflictError('MASTER_DATA_CHANGED', 'Master data changed in another editor.')
      }
      throw error
    }
  }
}
