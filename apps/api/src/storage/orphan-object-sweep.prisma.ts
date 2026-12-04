import { Inject, Injectable } from '@nestjs/common'
import { systemDatabaseClient } from '../common/database-identity.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { OBJECT_STORE, type ObjectStore } from './object-store.js'
import { sweepOrphanObjects, type OrphanObjectSweep } from './orphan-object-sweep.js'

/** The sweep as the lifecycle sweeps run it: one run goes on where the last one of this process stopped. */
@Injectable()
export class PrismaOrphanObjectSweep implements OrphanObjectSweep {
  private readonly prisma: EncryptedPrismaClient
  private pageToken: string | undefined

  constructor(
    @Inject(ENCRYPTED_PRISMA) prisma: EncryptedPrismaClient,
    @Inject(OBJECT_STORE) private readonly objects: ObjectStore,
  ) {
    // An object key names any user: the question crosses every user's rows (P11).
    this.prisma = systemDatabaseClient(prisma, 'receipt-object-sweep')
  }

  async run(now: Date): Promise<{ removed: number; checked: number }> {
    const result = await sweepOrphanObjects(
      {
        objects: this.objects,
        referenced: async (keys) => {
          const rows = await this.prisma.receiptFile.findMany({ where: { objectKey: { in: [...keys] } }, select: { objectKey: true } })
          return new Set(rows.map((row) => row.objectKey))
        },
      },
      now,
      this.pageToken,
    )
    this.pageToken = result.nextPageToken
    return { removed: result.removed, checked: result.checked }
  }
}
