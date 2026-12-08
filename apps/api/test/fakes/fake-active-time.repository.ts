import type { ActiveTimeRepository, ActiveTimeYear } from '../../src/active-time/active-time.repository.js'

/** In-memory active time (ADR-0126 §6): minutes per user and year, and the user's answer to the notice. */
export class FakeActiveTimeRepository implements ActiveTimeRepository {
  private readonly minutes = new Map<string, Map<number, number>>()
  private readonly answers = new Map<string, boolean>()
  private readonly until = new Map<string, Date>()

  async tracking(userId: string): Promise<boolean | null> {
    return this.answers.get(userId) ?? null
  }

  async setTracking(userId: string, tracking: boolean): Promise<void> {
    this.answers.set(userId, tracking)
  }

  async countedUntil(userId: string): Promise<Date | null> {
    return this.until.get(userId) ?? null
  }

  async add(userId: string, year: number, minutes: number, countedUntil: Date): Promise<void> {
    this.until.set(userId, countedUntil)
    const years = this.minutes.get(userId) ?? new Map<number, number>()
    years.set(year, (years.get(year) ?? 0) + minutes)
    this.minutes.set(userId, years)
  }

  async listForUser(userId: string): Promise<ActiveTimeYear[]> {
    return [...(this.minutes.get(userId) ?? new Map<number, number>()).entries()].sort(([a], [b]) => a - b).map(([year, minutes]) => ({ year, minutes }))
  }

  async deleteAll(userId: string): Promise<void> {
    this.minutes.delete(userId)
    this.until.delete(userId)
  }
}
