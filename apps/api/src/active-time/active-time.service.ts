import { Inject, Injectable } from '@nestjs/common'
import { ACTIVE_TIME_REPOSITORY, type ActiveTimeRepository } from './active-time.repository.js'
import type { ActiveTimeResponseDto } from './dto/active-time.dto.js'

/** Counts the active minutes per tax year while the user lets it (ADR-0126 §6). */
@Injectable()
export class ActiveTimeService {
  constructor(@Inject(ACTIVE_TIME_REPOSITORY) private readonly repo: ActiveTimeRepository) {}

  /** Adds the minutes when counting is on; off, the call is accepted and nothing is stored. */
  async add(userId: string, year: number, minutes: number): Promise<void> {
    if (!(await this.repo.isTracking(userId))) return
    await this.repo.add(userId, year, minutes)
  }

  async state(userId: string): Promise<ActiveTimeResponseDto> {
    const [tracking, years] = await Promise.all([this.repo.isTracking(userId), this.repo.listForUser(userId)])
    return { tracking, years: years.map((y) => ({ year: y.year, minutes: y.minutes })) }
  }

  async setTracking(userId: string, tracking: boolean): Promise<ActiveTimeResponseDto> {
    await this.repo.setTracking(userId, tracking)
    return this.state(userId)
  }

  async deleteAll(userId: string): Promise<ActiveTimeResponseDto> {
    await this.repo.deleteAll(userId)
    return this.state(userId)
  }
}
