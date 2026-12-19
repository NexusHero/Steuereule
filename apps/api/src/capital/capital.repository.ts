import { InvalidInputError } from '../common/domain-error.js'
import type { BankCertificate, Cents, CapitalFieldId } from '@steuereule/core'

export function guardAnnualEdit(record: CapitalRecord | null | undefined) {
  if (record?.certificates?.length) throw new InvalidInputError('FIELD_VALUE_INVALID', 'Edit the individual bank statements instead of the annual totals.')
}

export type CapitalCell = Cents | 'unklar' | null

export interface CapitalRecord {
  userId: string
  taxYear: number
  kapitalertraege: CapitalCell
  sparerPauschbetrag: CapitalCell
  kapitalertragsteuer: CapitalCell
  solidaritaetszuschlag: CapitalCell
  kirchensteuer: CapitalCell
  certificates?: BankCertificate[]
  owner?: CapitalOwner | null
  inhaber?: CapitalOwner | null
}

/** ADR-0054: whose depot — Person A, Person B, or a joint account. */
export type CapitalOwner = 'A' | 'B' | 'gemeinsam'
export const CAPITAL_REPOSITORY = Symbol('CAPITAL_REPOSITORY')

/** The persistence seam for the capital gains guided mask. */
export interface CapitalRepository {
  findForUserAndYear(userId: string, taxYear: number): Promise<CapitalRecord | null>
  /** The records of several years in one query; a year without a record is simply absent. */
  listForUserAndYears(userId: string, taxYears: readonly number[]): Promise<CapitalRecord[]>
  replaceCertificates(record: CapitalRecord): Promise<CapitalRecord>
  setField(userId: string, taxYear: number, field: CapitalFieldId, value: CapitalCell): Promise<CapitalRecord>
  setOwner(userId: string, taxYear: number, inhaber: CapitalOwner): Promise<CapitalRecord>
}
