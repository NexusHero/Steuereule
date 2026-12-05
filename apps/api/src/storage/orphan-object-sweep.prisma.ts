import { Inject, Injectable } from '@nestjs/common'
import { systemDatabaseClient } from '../common/database-identity.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { OBJECT_STORE, type ObjectStore } from './object-store.js'
import { sweepOrphanObjects, type OrphanObjectSweep } from './orphan-object-sweep.js'

/** The row of this sweep in BelegObjektSweep. */
const SWEEP_ID = 'receipt-orphans'

/**
 * The sweep as the lifecycle sweeps run it. Where a run stopped is kept in the database, not in the process: a
 * Cloud Run instance that scales to zero would forget it, and every new one would start again at the first key.
 * Two instances that run at once check the same keys; a second delete of an object is no error.
 */
@Injectable()
export class PrismaOrphanObjectSweep implements OrphanObjectSweep {
  private readonly prisma: EncryptedPrismaClient

  constructor(
    @Inject(ENCRYPTED_PRISMA) prisma: EncryptedPrismaClient,
    @Inject(OBJECT_STORE) private readonly objects: ObjectStore,
  ) {
    // An object key names any user: the question crosses every user's rows (P11).
    this.prisma = systemDatabaseClient(prisma, 'receipt-object-sweep')
  }

  async run(now: Date): Promise<{ removed: number; checked: number }> {
    const position = await this.prisma.receiptObjectSweep.findUnique({ where: { id: SWEEP_ID }, select: { resumeAfter: true } })
    const result = await sweepOrphanObjects(
      {
        objects: this.objects,
        referenced: async (keys) => {
          const rows = await this.prisma.receiptFile.findMany({ where: { objectKey: { in: [...keys] } }, select: { objectKey: true } })
          return new Set(rows.map((row) => row.objectKey))
        },
      },
      now,
      position?.resumeAfter ?? undefined,
    )
    const resumeAfter = result.resumeAfter ?? null
    await this.prisma.receiptObjectSweep.upsert({ where: { id: SWEEP_ID }, update: { resumeAfter }, create: { id: SWEEP_ID, resumeAfter } })
    return { removed: result.removed, checked: result.checked }
  }
}
