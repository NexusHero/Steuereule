import type { TaxOfficeReport } from '@steuereule/core'
import type { ActivePrefillAuthorization, PrefillAuthorizationRecord, PrefillRepository } from '../../src/prefill/prefill.repository.js'

/** In memory, with the semantics of the Prisma adapter: one authorisation per account, a report replaced only by a newer version. */
export class FakePrefillRepository implements PrefillRepository {
  readonly authorizations = new Map<string, PrefillAuthorizationRecord>()
  readonly reports = new Map<string, Map<string, TaxOfficeReport>>()
  readonly closed = new Map<string, number[]>()

  findAuthorization(userId: string): Promise<PrefillAuthorizationRecord | null> {
    return Promise.resolve(this.authorizations.get(userId) ?? null)
  }

  saveAuthorization(userId: string, record: PrefillAuthorizationRecord): Promise<void> {
    this.authorizations.set(userId, record)
    return Promise.resolve()
  }

  storeReports(userId: string, reports: readonly TaxOfficeReport[]): Promise<string[]> {
    const own = this.reports.get(userId) ?? new Map<string, TaxOfficeReport>()
    this.reports.set(userId, own)
    const changed = reports.filter((r) => (own.get(r.id)?.version ?? 0) < r.version)
    for (const r of changed) own.set(r.id, r)
    return Promise.resolve(changed.map((r) => r.id))
  }

  listReports(userId: string, taxYear?: number): Promise<TaxOfficeReport[]> {
    const all = [...(this.reports.get(userId)?.values() ?? [])]
    return Promise.resolve(all.filter((r) => taxYear === undefined || r.taxYear === taxYear))
  }

  closedYears(userId: string): Promise<number[]> {
    return Promise.resolve(this.closed.get(userId) ?? [])
  }

  listActiveAuthorizations(afterUserId: string | null, limit: number): Promise<ActivePrefillAuthorization[]> {
    const active = [...this.authorizations.entries()]
      .filter(([userId, record]) => record.status === 'aktiv' && record.code !== null && (afterUserId === null || userId > afterUserId))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, limit)
    return Promise.resolve(active.map(([userId, record]) => ({ userId, lastRetrievedAt: record.lastRetrievedAt })))
  }

  deleteAll(userId: string): Promise<void> {
    this.authorizations.delete(userId)
    this.reports.delete(userId)
    return Promise.resolve()
  }
}
