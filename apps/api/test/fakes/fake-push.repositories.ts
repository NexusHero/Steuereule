import type { NativePlatform } from '@steuereule/core'
import type { PushDeviceRecord, PushDeviceRepository } from '../../src/reminders/push-device.repository.js'
import type { WebPushSubscriptionRecord, WebPushSubscriptionRepository } from '../../src/reminders/web-push-subscription.repository.js'

/** In memory, with the semantics of the Prisma adapter: one token is one account's; registering takes it over. */
export class FakePushDeviceRepository implements PushDeviceRepository {
  readonly rows: Array<PushDeviceRecord & { userId: string; createdAt: Date; lastSeenAt: Date }> = []

  async register(userId: string, token: string, platform: NativePlatform, at: Date): Promise<void> {
    for (let index = this.rows.length - 1; index >= 0; index -= 1) if (this.rows[index]!.token === token && this.rows[index]!.userId !== userId) this.rows.splice(index, 1)
    const own = this.rows.find((row) => row.token === token && row.userId === userId)
    if (own) Object.assign(own, { platform, lastSeenAt: at })
    else this.rows.push({ userId, token, platform, createdAt: at, lastSeenAt: at })
  }

  async remove(userId: string, token: string): Promise<void> {
    this.removeWhere((row) => row.userId === userId && row.token === token)
  }

  async listForUser(userId: string): Promise<PushDeviceRecord[]> {
    return this.rows.filter((row) => row.userId === userId).map(({ platform, token }) => ({ platform, token }))
  }

  async removeToken(token: string): Promise<void> {
    this.removeWhere((row) => row.token === token)
  }

  private removeWhere(test: (row: (typeof this.rows)[number]) => boolean): void {
    for (let index = this.rows.length - 1; index >= 0; index -= 1) if (test(this.rows[index]!)) this.rows.splice(index, 1)
  }
}

export class FakeWebPushSubscriptionRepository implements WebPushSubscriptionRepository {
  readonly rows: Array<WebPushSubscriptionRecord & { userId: string }> = []

  async register(userId: string, subscription: WebPushSubscriptionRecord, _at?: Date): Promise<void> {
    this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => !(row.endpoint === subscription.endpoint && row.userId !== userId)))
    const own = this.rows.find((row) => row.endpoint === subscription.endpoint && row.userId === userId)
    if (own) Object.assign(own, subscription)
    else this.rows.push({ userId, ...subscription })
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => !(row.userId === userId && row.endpoint === endpoint)))
  }

  async listForUser(userId: string): Promise<WebPushSubscriptionRecord[]> {
    return this.rows.filter((row) => row.userId === userId).map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth }))
  }

  async removeEndpoint(endpoint: string): Promise<void> {
    this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => row.endpoint !== endpoint))
  }
}
