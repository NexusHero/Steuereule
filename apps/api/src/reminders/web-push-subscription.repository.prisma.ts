import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { withSystemDatabaseAccess } from '../common/database-identity.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { WebPushSubscriptionRecord, WebPushSubscriptionRepository } from './web-push-subscription.repository.js'

/** Like the push devices: the encrypted client, found by the endpoint's salted hash, a request as its user. */
@Injectable()
export class PrismaWebPushSubscriptionRepository implements WebPushSubscriptionRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async register(userId: string, subscription: WebPushSubscriptionRecord, at: Date): Promise<void> {
    const { endpoint, p256dh, auth } = subscription
    await withSystemDatabaseAccess('push-device-handover', () => this.prisma.webPushSubscription.deleteMany({ where: { endpoint, userId: { not: userId } } }))
    const refresh = async (): Promise<boolean> => (await this.prisma.webPushSubscription.updateMany({ where: { userId, endpoint }, data: { p256dh, auth, lastSeenAt: at } })).count > 0
    if (await refresh()) return
    try {
      await this.prisma.webPushSubscription.create({ data: { userId, endpoint, p256dh, auth, createdAt: at, lastSeenAt: at } })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
      await refresh()
    }
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    await this.prisma.webPushSubscription.deleteMany({ where: { userId, endpoint } })
  }

  async listForUser(userId: string): Promise<WebPushSubscriptionRecord[]> {
    return this.prisma.webPushSubscription.findMany({ where: { userId }, select: { endpoint: true, p256dh: true, auth: true }, orderBy: { createdAt: 'asc' } })
  }

  async removeEndpoint(endpoint: string): Promise<void> {
    await this.prisma.webPushSubscription.deleteMany({ where: { endpoint } })
  }
}
