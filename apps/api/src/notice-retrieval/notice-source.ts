import type { AssessmentPositionId } from '@steuereule/core'

export const NOTICE_SOURCE = Symbol('NOTICE_SOURCE')

/** A Steuerbescheid as the tax administration hands its data out electronically. */
export interface RetrievedNotice {
  /** The date of the Bescheid (ISO), where the data carries it. */
  readonly assessmentDate: string | null
  /** The assessed amounts by position, whole euros; a position the data does not carry is absent. */
  readonly amounts: Partial<Record<AssessmentPositionId, number>>
  /** The Erläuterungen as printed, one paragraph per line; null when the data carries none. */
  readonly explanations: string | null
}

/**
 * Where an electronic Steuerbescheid comes from (ADR-0128). The retrieval module owns the port; the adapter is the
 * ERiC library of the tax administration once the operator has its package and certificate, and until then
 * one that says it is not there (`UnavailableNoticeSource`). The tax ID is the taxpayer's; the adapter passes
 * it on and keeps nothing.
 */
export interface NoticeSource {
  /** False: nothing can be retrieved, and the app shows nothing of the retrieval. */
  readonly available: boolean
  /** The Bescheid of the year, or null while the tax administration has none to hand out. */
  retrieve(taxId: string, taxYear: number): Promise<RetrievedNotice | null>
}
