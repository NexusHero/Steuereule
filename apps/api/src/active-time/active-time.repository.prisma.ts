import { Inject, Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service.js'
import type { ActiveTimeRepository, ActiveTimeYear } from './active-time.repository.js'

@Injectable()
export class PrismaActiveTimeRepository implements ActiveTimeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async isTracking(userId: string): Promise<boolean> {
    const row = await this.prisma.activeTimeSetting.findUnique({ where: { userId } })
    return row?.tracking ?? true
  }

  async setTracking(userId: string, tracking: boolean): Promise<void> {
    await this.prisma.activeTimeSetting.upsert({ where: { userId }, create: { userId, tracking }, update: { tracking } })
  }

  async add(userId: string, year: number, minutes: number): Promise<void> {
    await this.prisma.activeTime.upsert({
      where: { userId_taxYear: { userId, taxYear: year } },
      create: { userId, taxYear: year, minutes },
      update: { minutes: { increment: minutes } },
    })
  }

  async listForUser(userId: string): Promise<readonly ActiveTimeYear[]> {
    const rows = await this.prisma.activeTime.findMany({ where: { userId }, orderBy: { taxYear: 'asc' } })
    return rows.map((r) => ({ year: r.taxYear, minutes: r.minutes }))
  }

  async deleteAll(userId: string): Promise<void> {
    await this.prisma.activeTime.deleteMany({ where: { userId } })
  }
}
