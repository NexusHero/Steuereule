import { InvalidInputError } from '../common/domain-error.js'
import type { BankCertificate, Cents, CapitalFieldId } from '@steuereule/core'

export const CAPITAL_DRAFTS = Symbol('CAPITAL_DRAFTS')
export interface CapitalDrafts {
  supersedeAnnualDrafts(userId: string, taxYear: number): Promise<void>
}

export function annualEditRestriction(record: CapitalRecord | null | undefined) {
  return record?.certificates?.length
    ? 'Die Jahressummen ergeben sich aus deiner Bankliste. Öffne unter Kapitalerträge „Bankbescheinigungen bearbeiten“ und prüfe dort die einzelnen Beträge und den Inhaber.'
    : null
}

export function guardAnnualEdit(record: CapitalRecord | null | undefined) {
  const hint = annualEditRestriction(record)
  if (hint) throw new InvalidInputError('FIELD_VALUE_INVALID', hint)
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
