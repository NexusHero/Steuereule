/** Active minutes per tax year and the switch that turns the counting off (ADR-0126 §6). */
export interface ActiveTimeYear {
  readonly year: number
  readonly minutes: number
}

export const ACTIVE_TIME_REPOSITORY = Symbol('ACTIVE_TIME_REPOSITORY')

export interface ActiveTimeRepository {
  /** No row means on. */
  isTracking(userId: string): Promise<boolean>
  setTracking(userId: string, tracking: boolean): Promise<void>
  /** The latest point in time the account's counted minutes reach to, over all its years; null before the first. */
  countedUntil(userId: string): Promise<Date | null>
  /** Adds the minutes to the year and notes how far the counted time now reaches. */
  add(userId: string, year: number, minutes: number, countedUntil: Date): Promise<void>
  listForUser(userId: string): Promise<readonly ActiveTimeYear[]>
  deleteAll(userId: string): Promise<void>
}
