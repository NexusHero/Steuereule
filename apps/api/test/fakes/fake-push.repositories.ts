import type { NativePlatform } from '@steuereule/core'
import type { PushDeviceRecord, PushDeviceRepository } from '../../src/reminders/push-device.repository.js'
import type { WebPushSubscriptionRecord, WebPushSubscriptionRepository } from '../../src/reminders/web-push-subscription.repository.js'

/**
 * In memory, with the semantics of the Prisma adapter: one row per token and account, bound to the registering
 * session; a registration never touches another account's row. `endSession` stands for a session that was revoked or
 * ran out: its rows are no longer listed (and are removed by the next list, like the reminder run does).
 */
export class FakePushDeviceRepository implements PushDeviceRepository {
  readonly rows: Array<PushDeviceRecord & { userId: string; sessionId: string; createdAt: Date; lastSeenAt: Date }> = []
  private readonly ended = new Set<string>()

  endSession(sessionId: string): void {
    this.ended.add(sessionId)
  }

  async register(userId: string, sessionId: string, token: string, platform: NativePlatform, at: Date): Promise<void> {
    const own = this.rows.find((row) => row.token === token && row.userId === userId)
    if (own) Object.assign(own, { platform, sessionId, lastSeenAt: at })
    else this.rows.push({ userId, sessionId, token, platform, createdAt: at, lastSeenAt: at })
  }

  async remove(userId: string, token: string): Promise<void> {
    this.removeWhere((row) => row.userId === userId && row.token === token)
  }

  async listForUser(userId: string, _now?: Date): Promise<PushDeviceRecord[]> {
    this.removeWhere((row) => row.userId === userId && this.ended.has(row.sessionId))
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
  readonly rows: Array<WebPushSubscriptionRecord & { userId: string; sessionId: string }> = []
  private readonly ended = new Set<string>()

  endSession(sessionId: string): void {
    this.ended.add(sessionId)
  }

  async register(userId: string, sessionId: string, subscription: WebPushSubscriptionRecord, _at?: Date): Promise<void> {
    const own = this.rows.find((row) => row.endpoint === subscription.endpoint && row.userId === userId)
    if (own) Object.assign(own, subscription, { sessionId })
    else this.rows.push({ userId, sessionId, ...subscription })
  }

  async remove(userId: string, endpoint: string): Promise<void> {
    this.keep((row) => !(row.userId === userId && row.endpoint === endpoint))
  }

  async listForUser(userId: string, _now?: Date): Promise<WebPushSubscriptionRecord[]> {
    this.keep((row) => !(row.userId === userId && this.ended.has(row.sessionId)))
    return this.rows.filter((row) => row.userId === userId).map(({ endpoint, p256dh, auth }) => ({ endpoint, p256dh, auth }))
  }

  async removeEndpoint(endpoint: string): Promise<void> {
    this.keep((row) => row.endpoint !== endpoint)
  }

  private keep(test: (row: (typeof this.rows)[number]) => boolean): void {
    this.rows.splice(0, this.rows.length, ...this.rows.filter(test))
  }
}
