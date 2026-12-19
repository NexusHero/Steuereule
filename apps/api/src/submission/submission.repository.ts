import type { TaxYearStatus } from '@steuereule/core'
import type { FilingVersionRecord } from '../assessment/filing-version.repository.js'

/** A version about to be frozen; the repository numbers it. */
export type NewFilingVersion = Omit<FilingVersionRecord, 'number' | 'versionId'>

export const SUBMISSION_REPOSITORY = Symbol('SUBMISSION_REPOSITORY')

/**
 * Write seam of the Abgabe (ADR-0098 §8), userId-scoped (ADR-0007). The frozen version, the year's
 * state and the audit row change together or not at all, so a year is never `eingereicht` without
 * the version its Bescheid-Abgleich needs.
 */
export interface SubmissionRepository {
  /** The state of the year's TaxYear row; null when the year has no row (nothing entered yet). */
  yearStatus(userId: string, taxYear: number): Promise<TaxYearStatus | null>
  /**
   * Freezes `version` as the year's latest version and marks the year `eingereicht`. A corrected return
   * supersedes the earlier version without erasing it; `replacedPrevious` says whether there was one.
   */
  record(version: NewFilingVersion): Promise<{ replacedPrevious: boolean }>
  /** Undo the last mark. Restore the preceding filing or the draft if none remains. */
  withdraw(userId: string, taxYear: number, versionId: string): Promise<void>
}
