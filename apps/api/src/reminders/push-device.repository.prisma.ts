import { Inject, Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { isNativePlatform, type NativePlatform } from '@steuereule/core'
import { withSystemDatabaseAccess } from '../common/database-identity.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { PushDeviceRecord, PushDeviceRepository } from './push-device.repository.js'

/**
 * The encrypted client: the token is encrypted at rest (ADR-0008) and found by its salted hash, which the extension
 * writes and queries by itself. A request runs as its user; the reminder run and the removal of an invalid token run
 * under system reasons set by their callers.
 */
@Injectable()
export class PrismaPushDeviceRepository implements PushDeviceRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async register(userId: string, token: string, platform: NativePlatform, at: Date): Promise<void> {
    // The token another account held is that account's row, out of this request's reach: a named system path removes it.
    await withSystemDatabaseAccess('push-device-handover', () => this.prisma.pushDevice.deleteMany({ where: { token, userId: { not: userId } } }))
    const refresh = async (): Promise<boolean> => (await this.prisma.pushDevice.updateMany({ where: { userId, token }, data: { platform, lastSeenAt: at } })).count > 0
    if (await refresh()) return
    try {
      await this.prisma.pushDevice.create({ data: { userId, token, platform, createdAt: at, lastSeenAt: at } })
    } catch (error) {
      // Two registrations of the same token at once: the loser finds the row of the winner.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error
      await refresh()
    }
  }

  async remove(userId: string, token: string): Promise<void> {
    await this.prisma.pushDevice.deleteMany({ where: { userId, token } })
  }

  async listForUser(userId: string): Promise<PushDeviceRecord[]> {
    const rows = await this.prisma.pushDevice.findMany({ where: { userId }, select: { platform: true, token: true }, orderBy: { createdAt: 'asc' } })
    return rows.flatMap((row) => (isNativePlatform(row.platform) ? [{ platform: row.platform, token: row.token }] : []))
  }

  async removeToken(token: string): Promise<void> {
    await this.prisma.pushDevice.deleteMany({ where: { token } })
  }
}
