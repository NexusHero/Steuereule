import { Inject, Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service.js'
import type { ActiveTimeRepository, ActiveTimeYear } from './active-time.repository.js'

@Injectable()
export class PrismaActiveTimeRepository implements ActiveTimeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async tracking(userId: string): Promise<boolean | null> {
    const row = await this.prisma.activeTimeSetting.findUnique({ where: { userId } })
    return row?.tracking ?? null
  }

  async setTracking(userId: string, tracking: boolean): Promise<void> {
    await this.prisma.activeTimeSetting.upsert({ where: { userId }, create: { userId, tracking }, update: { tracking } })
  }

  async countedUntil(userId: string): Promise<Date | null> {
    const latest = await this.prisma.activeTime.aggregate({ where: { userId }, _max: { countedUntil: true } })
    return latest._max.countedUntil
  }

  async add(userId: string, year: number, minutes: number, countedUntil: Date): Promise<void> {
    await this.prisma.activeTime.upsert({
      where: { userId_taxYear: { userId, taxYear: year } },
      create: { userId, taxYear: year, minutes, countedUntil },
      update: { minutes: { increment: minutes }, countedUntil },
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
