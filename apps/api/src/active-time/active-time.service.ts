import { Inject, Injectable } from '@nestjs/common'
import { ACTIVE_TIME_REPOSITORY, type ActiveTimeRepository } from './active-time.repository.js'
import type { ActiveTimeResponseDto } from './dto/active-time.dto.js'

const MINUTE_MS = 60_000
/** How far back a report may reach: the five minutes one call can carry. */
const MAX_BACKLOG_MS = 5 * MINUTE_MS

/**
 * Counts the active minutes per tax year (ADR-0126 §6) once the user has read the notice and not objected; before
 * that answer nothing is counted.
 */
@Injectable()
export class ActiveTimeService {
  constructor(@Inject(ACTIVE_TIME_REPOSITORY) private readonly repo: ActiveTimeRepository) {}

  /**
   * Adds the minutes when the user answered the notice with „count“; before the answer and after „do not count“ the
   * call is accepted and nothing is stored. The counted time of an
   * account never runs ahead of the clock: a report counts at most the minutes since the counted time last
   * reached, and at most five after a pause. Two tabs or a client that reports too much cannot count an hour
   * twice.
   */
  async add(userId: string, year: number, minutes: number, now: Date = new Date()): Promise<void> {
    if ((await this.repo.tracking(userId)) !== true) return
    const earliest = now.getTime() - MAX_BACKLOG_MS
    const from = Math.max(earliest, (await this.repo.countedUntil(userId))?.getTime() ?? earliest)
    const accepted = Math.min(minutes, Math.floor((now.getTime() - from) / MINUTE_MS))
    if (accepted <= 0) return
    await this.repo.add(userId, year, accepted, new Date(from + accepted * MINUTE_MS))
  }

  async state(userId: string): Promise<ActiveTimeResponseDto> {
    const [answer, years] = await Promise.all([this.repo.tracking(userId), this.repo.listForUser(userId)])
    return { tracking: answer === true, informed: answer !== null, years: years.map((y) => ({ year: y.year, minutes: y.minutes })) }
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
