/** Active minutes per tax year and the user's answer whether they are counted (ADR-0126 §6). */
export interface ActiveTimeYear {
  readonly year: number
  readonly minutes: number
}

export const ACTIVE_TIME_REPOSITORY = Symbol('ACTIVE_TIME_REPOSITORY')

export interface ActiveTimeRepository {
  /** What the user answered to the notice: count or do not count. Null before the answer: nothing is counted yet. */
  tracking(userId: string): Promise<boolean | null>
  setTracking(userId: string, tracking: boolean): Promise<void>
  /** The latest point in time the account's counted minutes reach to, over all its years; null before the first. */
  countedUntil(userId: string): Promise<Date | null>
  /** Adds the minutes to the year and notes how far the counted time now reaches. */
  add(userId: string, year: number, minutes: number, countedUntil: Date): Promise<void>
  listForUser(userId: string): Promise<readonly ActiveTimeYear[]>
  deleteAll(userId: string): Promise<void>
}
