// In-memory fake mirroring FakeProfileRepository: honours the real per-userId scoping and
// the derived-zuordnung contract without a database. `create`/`setSteuerjahr` mirror the
// real repository's return shapes; the derived Zuordnung state is left to BelegService (as
// in production, the repository stores facts, never the derived state — ADR-014/048).
import type {
  ReceiptRecord,
  ReceiptRepository,
  ReceiptFileMetaRecord,
  CreateReceiptData,
  RecordReadData,
  ReceiptFacts,
  ReceiptPageQuery,
  SetAssignmentData,
} from '../../src/receipt/receipt.repository.js'
import { receiptFolderOfKind, type HolderRef, type ReceiptType } from '@steuereule/core'

export class FakeReceiptRepository implements ReceiptRepository {
  private readonly rows: ReceiptRecord[] = []
  private seq = 0

  private readonly revisions = new Map<string, number>()

  private changed(userId: string) {
    this.revisions.set(userId, (this.revisions.get(userId) ?? 0) + 1)
  }

  async inboxRevision(userId: string) {
    return String(this.revisions.get(userId) ?? 0)
  }

  findAllForUser(userId: string): Promise<ReceiptRecord[]> {
    return Promise.resolve(
      this.rows
        .filter((row) => row.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    )
  }

  async listFactsForUser(userId: string): Promise<ReceiptFacts[]> {
    return (await this.findAllForUser(userId)).map((row) => {
      const { userId: _user, fileName: _name, updatedAt: _updated, holders: _holders, holderTaxYear: _holderYear, fileMeta: _meta, direction: _direction, ...facts } = row
      return facts
    })
  }

  async findPageForUser(userId: string, query: ReceiptPageQuery): Promise<ReceiptRecord[]> {
    const { after, folder } = query
    return (await this.findAllForUser(userId))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .filter((row) => folder === undefined || receiptFolderOfKind(row.kind) === folder)
      .filter((row) => after === undefined || row.createdAt < after.createdAt || (row.createdAt.getTime() === after.createdAt.getTime() && row.id < after.id))
      .slice(0, query.limit)
  }

  async findManyByIdsForUser(userId: string, ids: readonly string[]): Promise<ReceiptRecord[]> {
    return (await this.findAllForUser(userId)).filter((row) => ids.includes(row.id))
  }

  findByIdForUser(userId: string, id: string): Promise<ReceiptRecord | null> {
    return Promise.resolve(this.rows.find((row) => row.userId === userId && row.id === id) ?? null)
  }

  /** Without a cap a test seeds a row and always gets it back; with one it behaves like the port. */
  create(userId: string, data: CreateReceiptData): Promise<ReceiptRecord>
  create(userId: string, data: CreateReceiptData, maxRows: number): Promise<ReceiptRecord | null>
  create(userId: string, data: CreateReceiptData, maxRows = Number.POSITIVE_INFINITY): Promise<ReceiptRecord | null> {
    if (this.rows.filter((row) => row.userId === userId).length >= maxRows) return Promise.resolve(null)
    const now = new Date()
    const record: ReceiptRecord = {
      id: `beleg-${this.seq++}`,
      userId,
      fileName: data.fileName,
      ...(data.kind !== undefined ? { kind: data.kind } : {}),
      ...(data.belegdatum !== undefined ? { belegdatum: data.belegdatum } : {}),
      ...(data.zahlungsdatum !== undefined ? { zahlungsdatum: data.zahlungsdatum } : {}),
      ...(data.direction !== undefined ? { direction: data.direction } : {}),
      ...(data.uploadedByClientId !== undefined ? { uploadedByClientId: data.uploadedByClientId } : {}),
      taxYear: null,
      proposalDismissed: false,
      fileMeta: null,
      createdAt: now,
      updatedAt: now,
    }
    this.changed(record.userId)
    this.rows.push(record)
    return Promise.resolve(record)
  }

  setAssignment(userId: string, id: string, data: SetAssignmentData): Promise<ReceiptRecord | null> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.id === id)
    if (index === -1) return Promise.resolve(null)
    const updated: ReceiptRecord = {
      ...this.rows[index]!,
      taxYear: data.taxYear,
      proposalDismissed: data.proposalDismissed,
      updatedAt: new Date(),
    }
    this.changed(userId)
    this.rows[index] = updated
    return Promise.resolve(updated)
  }

  setHolders(userId: string, id: string, holders: readonly HolderRef[], taxYear: number): Promise<ReceiptRecord | null> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.id === id)
    if (index === -1) return Promise.resolve(null)
    const updated: ReceiptRecord = { ...this.rows[index]!, holders: [...holders], holderTaxYear: holders.length > 0 ? taxYear : null, updatedAt: new Date() }
    this.changed(userId)
    this.rows[index] = updated
    return Promise.resolve(updated)
  }

  setKind(userId: string, id: string, kind: ReceiptType): Promise<ReceiptRecord | null> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.id === id)
    if (index === -1) return Promise.resolve(null)
    const updated: ReceiptRecord = { ...this.rows[index]!, kind, updatedAt: new Date() }
    this.changed(userId)
    this.rows[index] = updated
    return Promise.resolve(updated)
  }

  recordRead(userId: string, id: string, data: RecordReadData): Promise<ReceiptRecord | null> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.id === id)
    if (index === -1) return Promise.resolve(null)
    const updated: ReceiptRecord = {
      ...this.rows[index]!,
      readAt: new Date(),
      readOutcome: data.outcome,
      readReason: data.reason,
      draftsTaxYear: data.draftsTaxYear,
      ...(data.taxYear !== undefined ? { taxYear: data.taxYear } : {}),
      updatedAt: new Date(),
    }
    this.changed(userId)
    this.rows[index] = updated
    return Promise.resolve(updated)
  }

  deleteForUser(userId: string, id: string): Promise<boolean> {
    const index = this.rows.findIndex((row) => row.userId === userId && row.id === id)
    if (index === -1) return Promise.resolve(false)
    this.changed(userId)
    this.rows.splice(index, 1)
    return Promise.resolve(true)
  }

  setFileMeta(userId: string, id: string, fileMeta: ReceiptFileMetaRecord | null): void {
    const index = this.rows.findIndex((row) => row.userId === userId && row.id === id)
    if (index === -1) return
    this.changed(userId)
    this.rows[index] = {
      ...this.rows[index]!,
      fileMeta,
      updatedAt: new Date(),
    }
  }

  /** Test seam: seed a record directly, bypassing create()'s audit side-effects. */
  seed(record: ReceiptRecord): void {
    this.changed(record.userId)
    this.rows.push(record)
  }

  recordCount(): number {
    return this.rows.length
  }
}
