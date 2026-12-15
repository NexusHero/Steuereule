import type { Cents } from '@steuereule/core'

/** Cents in whole-euro steps per due date (10.3., 10.6., 10.9., 10.12.); null = not entered. */
export type PrepaymentAmounts = readonly [Cents | null, Cents | null, Cents | null, Cents | null]

/** The notice on income tax prepayments of one year (Vorauszahlungsbescheid, § 37 Abs. 3 EStG; ADR-0119). */
export interface PrepaymentNoticeRecord {
  readonly userId: string
  readonly taxYear: number
  /** ISO yyyy-mm-dd; null = not entered. */
  readonly noticeDate: string | null
  readonly amountsEur: PrepaymentAmounts
}

export const PREPAYMENT_NOTICE_REPOSITORY = Symbol('PREPAYMENT_NOTICE_REPOSITORY')

/** The persistence seam of the notice; one row per user and year. */
export interface PrepaymentNoticeRepository {
  find(userId: string, taxYear: number): Promise<PrepaymentNoticeRecord | null>
  /** Writes the whole notice, with its WRITE row in the access log. */
  save(record: PrepaymentNoticeRecord): Promise<PrepaymentNoticeRecord>
}
