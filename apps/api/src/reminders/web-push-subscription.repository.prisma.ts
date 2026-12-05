import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import { endedSessionWhere, liveSessionWhere } from './push-session.js'
import type { WebPushSubscriptionRecord, WebPushSubscriptionRepository } from './web-push-subscription.repository.js'

/** Like the push devices: the encrypted client, found by the endpoint's salted hash, a request as its user. */
@Injectable()
export class PrismaWebPushSubscriptionRepository implements WebPushSubscriptionRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async register(userId: string, sessionId: string, subscription: WebPushSubscriptionRecord, at: Date): Promise<void> {
    const { endpoint, p256dh, auth } = subscription
    const refresh = async (): Promise<boolean> => (await this.prisma.webPushSubscription.updateMany({ where: { userId, endpoint }, data: { p256dh, auth, sessionId, lastSeenAt: at } })).count > 0
    if (await refresh()) return
    try {
      await this.prisma.webPushSubscription.create({ data: { userId, sessionId, endpoint, p256dh, auth, createdAt: at, lastSeenAt: at } })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
      await refresh()
    }
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    await this.prisma.webPushSubscription.deleteMany({ where: { userId, endpoint } })
  }

  async listForUser(userId: string, now: Date): Promise<WebPushSubscriptionRecord[]> {
    await this.prisma.webPushSubscription.deleteMany({ where: { userId, ...endedSessionWhere(now) } })
    return this.prisma.webPushSubscription.findMany({ where: { userId, session: { is: liveSessionWhere(now) } }, select: { endpoint: true, p256dh: true, auth: true }, orderBy: { createdAt: 'asc' } })
  }

  async removeEndpoint(endpoint: string): Promise<void> {
    await this.prisma.webPushSubscription.deleteMany({ where: { endpoint } })
  }
}
