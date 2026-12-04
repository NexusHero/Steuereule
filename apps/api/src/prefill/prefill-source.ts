import type { TaxOfficeReport } from '@steuereule/core'

export const PREFILL_SOURCE = Symbol('PREFILL_SOURCE')

export type RevocationResult = 'widerrufen' | 'nicht-unterstuetzt'

/**
 * Where the reports come from (ADR-0121 rule 16): the ERiC sidecar once the software-maker registration and the
 * operator's certificate exist, a fake with synthetic reports for development and tests, and otherwise nothing.
 * The tax ID and the code are the taxpayer's; the adapter passes them on and keeps neither.
 */
export interface PrefillSource {
  /** False: the feature is off and invisible in the app. */
  readonly available: boolean
  /** Files the request for the retrieval authorisation; the code arrives by post. */
  request(taxId: string): Promise<void>
  /** Whether the tax administration accepts the code for this tax ID. */
  activate(taxId: string, code: string): Promise<boolean>
  /** The reports of the given years, each in its latest version. */
  retrieve(taxId: string, code: string, taxYears: readonly number[]): Promise<TaxOfficeReport[]>
  /** Withdraws the authorisation where the procedure offers that (an open fact of ADR-0121). */
  revoke(taxId: string, code: string): Promise<RevocationResult>
}
