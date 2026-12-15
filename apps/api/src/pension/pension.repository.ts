import type { Cents, PensionFieldId } from '@steuereule/core'

export type PensionAmount = Cents | 'unklar' | null
export type PensionAmountField = 'jahresbetrag' | 'rentenfreibetrag'
export type PensionEntry = [field: PensionAmountField, value: PensionAmount] |
  [field: Exclude<PensionFieldId, PensionAmountField>, value: string | null]

export interface PensionRecord {
  userId: string
  taxYear: number
  rentenart: string | null
  jahresbetrag: PensionAmount
  rentenbeginnJahr: string | null
  rentenfreibetrag?: PensionAmount
  alterBeiRentenbeginn: string | null
}

export const PENSION_REPOSITORY = Symbol('PENSION_REPOSITORY')

/** The persistence seam for the pension / Rentner guided mask. */
export interface PensionRepository {
  findForUserAndYear(userId: string, taxYear: number): Promise<PensionRecord | null>
  /** The records of several years in one query; a year without a record is simply absent. */
  listForUserAndYears(userId: string, taxYears: readonly number[]): Promise<PensionRecord[]>
  setField(userId: string, taxYear: number, ...entry: PensionEntry): Promise<PensionRecord>
  setPensionKind(userId: string, taxYear: number, kind: string | null): Promise<PensionRecord>
}
