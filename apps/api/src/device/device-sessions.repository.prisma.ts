import { Inject, Injectable } from '@nestjs/common'
import { SESSION_ABSOLUTE_MAX_AGE_MS } from '../session/session-lifetime.js'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { DeviceSessions } from './device-sessions.repository.js'

@Injectable()
export class PrismaDeviceSessions implements DeviceSessions {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async list(userId: string, now: Date) {
    const rows = await this.prisma.session.findMany({
      where: { userId, expiresAt: { gt: now }, createdAt: { gt: new Date(now.getTime() - SESSION_ABSOLUTE_MAX_AGE_MS) } },
      select: { id: true, userAgent: true, loginRegion: true, updatedAt: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    })
    return rows.map(({ id, userAgent, updatedAt, loginRegion }) => ({ id, userAgent, updatedAt: updatedAt.toISOString(), region: loginRegion }))
  }
}
