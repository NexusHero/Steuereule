import type { ActiveTimeRepository, ActiveTimeYear } from '../../src/active-time/active-time.repository.js'

/** In-memory active time (ADR-0126 §6): minutes per user and year, the switch per user, on by default. */
export class FakeActiveTimeRepository implements ActiveTimeRepository {
  private readonly minutes = new Map<string, Map<number, number>>()
  private readonly off = new Set<string>()

  async isTracking(userId: string): Promise<boolean> {
    return !this.off.has(userId)
  }

  async setTracking(userId: string, tracking: boolean): Promise<void> {
    if (tracking) this.off.delete(userId)
    else this.off.add(userId)
  }

  async add(userId: string, year: number, minutes: number): Promise<void> {
    const years = this.minutes.get(userId) ?? new Map<number, number>()
    years.set(year, (years.get(year) ?? 0) + minutes)
    this.minutes.set(userId, years)
  }

  async listForUser(userId: string): Promise<ActiveTimeYear[]> {
    return [...(this.minutes.get(userId) ?? new Map<number, number>()).entries()].sort(([a], [b]) => a - b).map(([year, minutes]) => ({ year, minutes }))
  }

  async deleteAll(userId: string): Promise<void> {
    this.minutes.delete(userId)
  }
}
