import { ConflictError } from '../common/domain-error.js'

export interface TaxYearRolloverRecord {
  id: string
  userId: string
  taxYear: number
  lastYear: number
  createdAt: Date
}

export const TAX_YEAR_ROLLOVER_REPOSITORY = Symbol('TAX_YEAR_ROLLOVER_REPOSITORY')

/** The answer to a second takeover of the same year, from the service's check or the database's unique index. */
export function alreadyTakenOver(): ConflictError {
  return new ConflictError('ALREADY_TAKEN_OVER', 'This tax year was already taken over.')
}

/** The persistence seam recording which tax year was taken over from which previous year. */
export interface TaxYearRolloverRepository {
  findForUserAndYear(userId: string, taxYear: number): Promise<TaxYearRolloverRecord | null>
  /** Throws `alreadyTakenOver()` when the year already has a record (unique per user and year). */
  record(userId: string, taxYear: number, lastYear: number): Promise<TaxYearRolloverRecord>
  deleteForUser(userId: string): Promise<number>
  listForUser(userId: string): Promise<TaxYearRolloverRecord[]>
}
