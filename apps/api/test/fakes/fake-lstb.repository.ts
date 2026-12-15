// In-memory fake mirroring FakeBelegRepository: honours the real per-(userId, steuerjahr)
// scoping and the one-row-per-year contract without a database (ADR-0004). `setFeld` mirrors
// the real repository's return shape (the full record) and upsert semantics; the derived
// LstbZustand is left to LstbService (as in production, the repository stores facts, never
// the derived state — ADR-014/048).
import { exactCentsFromText, type Cents, type WageCell, type WageTaxCertificateFieldId } from '@steuereule/core'
import type { LstbLinePatch, WageTaxCertificateChurchTax, WageTaxCertificateRecord, WageTaxCertificateRepository } from '../../src/lstb/lstb.repository.js'

function key(userId: string, taxYear: number): string {
  return `${userId}::${taxYear}`
}

export class FakeLstbRepository implements WageTaxCertificateRepository {
  private readonly store = new Map<string, WageTaxCertificateRecord>()

  findForUserAndYear(userId: string, taxYear: number): Promise<WageTaxCertificateRecord | null> {
    return Promise.resolve(this.store.get(key(userId, taxYear)) ?? null)
  }

  setField(userId: string, taxYear: number, field: WageTaxCertificateFieldId, value: WageCell): Promise<WageTaxCertificateRecord> {
    const k = key(userId, taxYear)
    const existing = this.store.get(k)
    const record: WageTaxCertificateRecord = existing ?? {
      userId,
      taxYear,
      bruttoarbeitslohn: null,
      lohnsteuer: null,
      sozialversicherung: null,
    }
    const updated: WageTaxCertificateRecord = { ...record, [field]: value }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  setChurchTax(userId: string, taxYear: number, values: WageTaxCertificateChurchTax): Promise<WageTaxCertificateRecord> {
    const k = key(userId, taxYear)
    const record: WageTaxCertificateRecord = this.store.get(k) ?? { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null }
    const updated: WageTaxCertificateRecord = { ...record, ...values }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  setEmployer(userId: string, taxYear: number, arbeitgeber: string | null): Promise<WageTaxCertificateRecord> {
    const k = key(userId, taxYear)
    const record: WageTaxCertificateRecord = this.store.get(k) ?? { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null }
    const updated: WageTaxCertificateRecord = { ...record, arbeitgeber }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  setSubsidies(userId: string, taxYear: number, zuschuesseKvPv: Cents | null): Promise<WageTaxCertificateRecord> {
    const k = key(userId, taxYear)
    const record: WageTaxCertificateRecord = this.store.get(k) ?? { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null }
    const updated: WageTaxCertificateRecord = { ...record, zuschuesseKvPv }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  setLines(userId: string, taxYear: number, lines: LstbLinePatch): Promise<WageTaxCertificateRecord> {
    const k = key(userId, taxYear)
    const record: WageTaxCertificateRecord = this.store.get(k) ?? { userId, taxYear, bruttoarbeitslohn: null, lohnsteuer: null, sozialversicherung: null }
    const updated: WageTaxCertificateRecord = { ...record, ...lines }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  /** Existing synthetic certificate fixtures use the same decimal strings as a legacy database. */
  seed(record: { [K in keyof WageTaxCertificateRecord]: K extends 'taxYear' ? number : K extends 'userId' ? string : string | null }): void {
    const { userId, taxYear, arbeitgeber, wageColumns, ...fields } = record
    const read = (v: string | null) => v == null || v === 'unklar' ? v : exactCentsFromText(v)
    this.store.set(key(userId, taxYear), {
      userId, taxYear, arbeitgeber: arbeitgeber ?? null, wageColumns: wageColumns ?? null,
      bruttoarbeitslohn: read(fields.bruttoarbeitslohn),
      lohnsteuer: read(fields.lohnsteuer),
      sozialversicherung: read(fields.sozialversicherung),
      ...Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, read(value)])),
    })
  }
}
