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
  add(userId: string, year: number, minutes: number): Promise<void>
  listForUser(userId: string): Promise<readonly ActiveTimeYear[]>
  deleteAll(userId: string): Promise<void>
}
