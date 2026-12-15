import { depreciationReset } from '@steuereule/core'
// In-memory fake mirroring FakeRenteRepository: honours the real (userId, steuerjahr, id)
// scoping and the one-row-per-object contract without a database (ADR-0004). `create`/`setFeld`
// mirror the real repository's return shape and semantics (setFeld returns null for a foreign or
// unknown objectId — never a cross-user update); the derived facts are left to VermietungService
// (as in production, the repository stores facts, never the derived state — ADR-014/048).
import type { RentalFieldId } from '@steuereule/core'
import type { RentalAttributes, RentalCarryOver, RentalObjectRecord, RentalRepository } from '../../src/rental/rental.repository.js'

function key(userId: string, taxYear: number): string {
  return `${userId}::${taxYear}`
}

export class FakeRentalRepository implements RentalRepository {
  private readonly store = new Map<string, RentalObjectRecord>()
  private counter = 0

  listForUserAndYear(userId: string, taxYear: number): Promise<RentalObjectRecord[]> {
    const k = key(userId, taxYear)
    return Promise.resolve([...this.store.values()].filter((r) => key(r.userId, r.taxYear) === k))
  }

  listForUser(userId: string): Promise<RentalObjectRecord[]> {
    return Promise.resolve([...this.store.values()].filter((r) => r.userId === userId).sort((a, b) => a.taxYear - b.taxYear))
  }

  create(userId: string, taxYear: number, carry?: RentalCarryOver): Promise<RentalObjectRecord> {
    this.counter += 1
    const record: RentalObjectRecord = {
      id: `fake-id-${this.counter}`,
      userId,
      taxYear,
      mieteinnahmen: null,
      anschaffungskosten: null,
      baujahr: null,
      depreciationStatement: null,
      werbungskosten: null,
      propertyKey: carry?.propertyKey ?? `fake-key-${this.counter}`,
      anschaffungsdatum: carry?.anschaffungsdatum ?? null,
      erhaltungsaufwand: null,
    }
    this.store.set(`${key(userId, taxYear)}::${record.id}`, record)
    return Promise.resolve(record)
  }

  setField(userId: string, taxYear: number, propertyId: string, field: RentalFieldId, value: string | null): Promise<RentalObjectRecord | null> {
    const k = `${key(userId, taxYear)}::${propertyId}`
    const existing = this.store.get(k)
    if (existing === undefined) return Promise.resolve(null)
    const updated: RentalObjectRecord = { ...existing, ...depreciationReset(existing, { [field]: value }), [field]: value }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  setAddress(
    userId: string,
    taxYear: number,
    propertyId: string,
    attributes: RentalAttributes,
  ): Promise<RentalObjectRecord | null> {
    const k = `${key(userId, taxYear)}::${propertyId}`
    const existing = this.store.get(k)
    if (existing === undefined) return Promise.resolve(null)
    const defined = Object.fromEntries(Object.entries(attributes).filter(([, v]) => v !== undefined))
    const updated: RentalObjectRecord = { ...existing, ...depreciationReset(existing, attributes), ...defined }
    this.store.set(k, updated)
    return Promise.resolve(updated)
  }

  delete(userId: string, taxYear: number, propertyId: string): Promise<boolean> {
    return Promise.resolve(this.store.delete(`${key(userId, taxYear)}::${propertyId}`))
  }

  /** Test seam: seed a full record directly, bypassing the create/setFeld paths. */
  seed(record: RentalObjectRecord): void {
    this.store.set(`${key(record.userId, record.taxYear)}::${record.id}`, record)
  }
}
