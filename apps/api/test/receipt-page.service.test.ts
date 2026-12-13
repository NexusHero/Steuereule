// The Belege inbox in pages (keyset cursor) with the counts the screen used to compute over the whole
// list: total, open, per folder and the one-tap proposals. In-memory fakes, no database.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuditService } from '../src/audit/audit.service.js'
import { InvalidInputError } from '../src/common/domain-error.js'
import { ReceiptService } from '../src/receipt/receipt.service.js'
import { FakeAuditRepository } from './fakes/fake-audit.repository.js'
import { FakeReceiptRepository } from './fakes/fake-receipt.repository.js'
import { InMemoryStorageAdapter } from './fakes/in-memory-storage.adapter.js'
import { FakeMalwareScanner } from './fakes/fake-malware-scanner.js'

const USER = 'user-1'
const OTHER = 'user-2'

describe('ReceiptService.listPage', () => {
  let service: ReceiptService

  beforeEach(() => {
    service = new ReceiptService(new FakeReceiptRepository(), new AuditService(new FakeAuditRepository()), new InMemoryStorageAdapter(), new FakeMalwareScanner())
  })

  async function upload(fileName: string, extra: { kind?: 'Lohnausweis' | 'Saeule3a' | 'Steuerbescheid' | 'Sonstiges'; zahlungsdatum?: string; userId?: string } = {}) {
    await new Promise((resolve) => setTimeout(resolve, 2))
    return service.create(extra.userId ?? USER, { fileName, ...(extra.kind ? { kind: extra.kind } : {}), ...(extra.zahlungsdatum ? { zahlungsdatum: extra.zahlungsdatum } : {}) })
  }

  it('returns newest first, cuts at the limit and hands out a cursor for the rest', async () => {
    for (const n of [1, 2, 3, 4, 5]) await upload(`b${n}.pdf`)

    const first = await service.listPage(USER, { limit: 2 })
    expect(first.items.map((r) => r.fileName)).toEqual(['b5.pdf', 'b4.pdf'])
    expect(first.nextCursor).not.toBeNull()

    const second = await service.listPage(USER, { limit: 2, cursor: first.nextCursor! })
    expect(second.items.map((r) => r.fileName)).toEqual(['b3.pdf', 'b2.pdf'])

    const last = await service.listPage(USER, { limit: 2, cursor: second.nextCursor! })
    expect(last.items.map((r) => r.fileName)).toEqual(['b1.pdf'])
    expect(last.nextCursor).toBeNull()
  })

  it('counts over every Beleg of the user, not just the page', async () => {
    await upload('a.pdf', { kind: 'Lohnausweis' })
    await upload('b.pdf', { kind: 'Saeule3a' })
    await upload('c.pdf', { kind: 'Steuerbescheid' })
    await upload('d.pdf')
    await upload('e.pdf', { kind: 'Sonstiges' })
    await upload('fremd.pdf', { kind: 'Lohnausweis', userId: OTHER })

    const page = await service.listPage(USER, { limit: 1 })
    expect(page.items).toHaveLength(1)
    expect(page.counts).toMatchObject({ total: 5, open: 5, folders: { einkuenfte: 1, vorsorge: 1, bescheide: 1, weitere: 2 } })
  })

  it('filters by folder and still counts every folder', async () => {
    await upload('a.pdf', { kind: 'Lohnausweis' })
    await upload('b.pdf', { kind: 'Saeule3a' })
    await upload('c.pdf')

    const page = await service.listPage(USER, { limit: 10, folder: 'weitere' })
    expect(page.items.map((r) => r.fileName)).toEqual(['c.pdf'])
    expect(page.counts.total).toBe(3)
  })

  it('lists the proposals that only wait for a yes, over all pages', async () => {
    const a = await upload('a.pdf', { zahlungsdatum: '2025-03-01' })
    await upload('b.pdf')
    const c = await upload('c.pdf', { zahlungsdatum: '2024-05-01' })

    const page = await service.listPage(USER, { limit: 1 })
    expect(page.counts.proposals).toEqual(expect.arrayContaining([{ id: a.id, taxYear: 2025 }, { id: c.id, taxYear: 2024 }]))
    expect(page.counts.proposals).toHaveLength(2)
  })

  it('counts the Belege that still have no confirmed year', async () => {
    const a = await upload('a.pdf', { zahlungsdatum: '2025-03-01' })
    await upload('b.pdf')
    await upload('c.pdf')
    await service.setAssignment(USER, a.id, { taxYear: 2025, proposalDismissed: false })

    const page = await service.listPage(USER, { limit: 1 })
    expect(page.counts.unassigned).toBe(2)
  })

  it('refreshes the inbox counts after assigning a proposal between pages', async () => {
    const earlier = await upload('a.pdf', { zahlungsdatum: '2025-03-01' })
    await upload('b.pdf')
    const first = await service.listPage(USER, { limit: 1 })
    expect(first.counts.proposals).toHaveLength(1)
    await service.setAssignment(USER, earlier.id, { taxYear: 2025, proposalDismissed: false })
    const next = await service.listPage(USER, { limit: 1, cursor: first.nextCursor! })
    expect(next.items[0]?.assignment).toEqual({ kind: 'zugeordnet', taxYear: 2025 })
    expect(next.counts.proposals).toEqual([])
  })

  it('answers an empty inbox with zero counts', async () => {
    const page = await service.listPage(USER, { limit: 10 })
    expect(page).toEqual({ items: [], nextCursor: null, counts: { total: 0, open: 0, unassigned: 0, folders: { einkuenfte: 0, vorsorge: 0, bescheide: 0, weitere: 0 }, proposals: [] } })
  })

  it('refuses a cursor it did not hand out', async () => {
    await expect(service.listPage(USER, { limit: 2, cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(InvalidInputError)
  })
})

it.each([[30, 0], [300, 1], [5000, 1]])('bounds metadata reads for %i receipts to %i', async (size, expectedReads) => {
  const repository = new FakeReceiptRepository()
  const storage = new InMemoryStorageAdapter()
  const service = new ReceiptService(repository, new AuditService(new FakeAuditRepository()), storage, new FakeMalwareScanner())
  for (let i = 0; i < size; i++) await repository.create(USER, { fileName: String(i) })
  const facts = vi.spyOn(repository, 'listFactsForUser')
  const keys = vi.spyOn(storage, 'listContentKeys')
  const seen = new Set<string>()
  let cursor: string | null = null
  do {
    const page = await service.listPage(USER, { limit: 30, cursor: cursor ?? undefined })
    expect(page.counts.total).toBe(size)
    for (const item of page.items) seen.add(item.id)
    cursor = page.nextCursor
  } while (cursor)
  expect(seen.size).toBe(size)
  expect(facts).toHaveBeenCalledTimes(expectedReads)
  expect(keys).toHaveBeenCalledTimes(1)
}, 30000)

it('rebuilds the index after expiry and on a fresh page', async () => {
  const repository = new FakeReceiptRepository()
  const service = new ReceiptService(repository, new AuditService(new FakeAuditRepository()), new InMemoryStorageAdapter(), new FakeMalwareScanner())
  for (const fileName of ['a.pdf', 'b.pdf', 'c.pdf']) await repository.create(USER, { fileName })
  const facts = vi.spyOn(repository, 'listFactsForUser')
  vi.useFakeTimers()
  try {
    const page = await service.listPage(USER, { limit: 1 })
    await vi.advanceTimersByTimeAsync(121_000)
    const next = await service.listPage(USER, { limit: 1, cursor: page.nextCursor! })
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id)
    expect(facts).toHaveBeenCalledTimes(2)
    await service.listPage(USER, { limit: 1 })
    expect(facts).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
  }
})

it('does not republish a stale inbox after a concurrent delete', async () => {
  const repository = new FakeReceiptRepository()
  const service = new ReceiptService(repository, new AuditService(new FakeAuditRepository()), new InMemoryStorageAdapter(), new FakeMalwareScanner())
  const receipt = await service.create(USER, { fileName: 'old.pdf' })
  await service.create(USER, { fileName: 'next.pdf' })
  await service.create(USER, { fileName: 'new.pdf' })
  const read = repository.listFactsForUser.bind(repository)
  let resume!: () => void
  const pause = new Promise<void>(resolve => { resume = resolve })
  let ready!: () => void
  const started = new Promise<void>(resolve => { ready = resolve })
  vi.spyOn(repository, 'listFactsForUser').mockImplementationOnce(async user => {
    const facts = await read(user)
    ready()
    await pause
    return facts
  })
  const first = service.listPage(USER, { limit: 1 })
  await started
  await service.delete(USER, receipt.id)
  resume()
  const cursor = (await first).nextCursor!
  const next = await service.listPage(USER, { limit: 1, cursor })
  expect(next.counts.total).toBe(2)
})
