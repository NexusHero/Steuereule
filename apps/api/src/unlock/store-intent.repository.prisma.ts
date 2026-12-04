import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service.js'
import { StoreTransactionBoundError, type StoreIntent, type StoreIntentRepository } from './store-intent.repository.js'
import type { UnlockTier } from './unlock.repository.js'

const toIntent = (row: { id: string; userId: string; taxYear: number; tier: string; transactionRef: string | null }): StoreIntent => ({
  id: row.id,
  userId: row.userId,
  taxYear: row.taxYear,
  tier: row.tier === 'selbststaendig' ? 'selbststaendig' : 'standard',
  transactionRef: row.transactionRef,
})

@Injectable()
export class PrismaStoreIntentRepository implements StoreIntentRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findOpen(userId: string, taxYear: number, tier: UnlockTier): Promise<StoreIntent | null> {
    const row = await this.prisma.storePurchaseIntent.findFirst({ where: { userId, taxYear, tier, transactionRef: null }, orderBy: { createdAt: 'desc' } })
    return row === null ? null : toIntent(row)
  }

  async create(userId: string, taxYear: number, tier: UnlockTier): Promise<StoreIntent> {
    return toIntent(await this.prisma.storePurchaseIntent.create({ data: { userId, taxYear, tier } }))
  }

  async find(userId: string, id: string): Promise<StoreIntent | null> {
    const row = await this.prisma.storePurchaseIntent.findFirst({ where: { id, userId } })
    return row === null ? null : toIntent(row)
  }

  async bind(userId: string, id: string, transactionRef: string): Promise<void> {
    try {
      // Only an unbound intent, or one already bound to this very transaction, takes it.
      const { count } = await this.prisma.storePurchaseIntent.updateMany({ where: { id, userId, OR: [{ transactionRef: null }, { transactionRef }] }, data: { transactionRef } })
      if (count === 0) throw new StoreTransactionBoundError()
    } catch (error) {
      // The unique index: another intent holds this transaction.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new StoreTransactionBoundError()
      throw error
    }
  }
}
