import { describe, expect, it } from 'vitest'
import { ORPHAN_MIN_AGE_MS, ORPHAN_SWEEP_MAX_PAGES, ORPHAN_SWEEP_PAGE_SIZE, sweepOrphanObjects } from '../src/storage/orphan-object-sweep.js'
import { InMemoryObjectStore } from './fakes/in-memory-object-store.js'

const NOW = new Date('2026-12-04T12:00:00Z')
const OLD = new Date(NOW.getTime() - ORPHAN_MIN_AGE_MS - 1)
const FRESH = new Date(NOW.getTime() - ORPHAN_MIN_AGE_MS + 60_000)

function storeWith(objects: Record<string, Date>): InMemoryObjectStore {
  const store = new InMemoryObjectStore()
  for (const [key, lastModified] of Object.entries(objects)) store.objects.set(key, { body: Buffer.from(key), lastModified })
  return store
}

const referencedBy = (named: readonly string[]) => async (keys: readonly string[]) => new Set(keys.filter((key) => named.includes(key)))

describe('the orphan sweep of the receipt bucket (ADR-0123)', () => {
  it('removes old objects no row names, and keeps the named ones', async () => {
    const store = storeWith({ 'u1/kept': OLD, 'u1/orphan': OLD, 'u2/orphan': OLD })
    const run = await sweepOrphanObjects({ objects: store, referenced: referencedBy(['u1/kept']) }, NOW)
    expect([...store.objects.keys()]).toEqual(['u1/kept'])
    expect(run).toEqual({ removed: 2, checked: 3 })
  })

  it('leaves an object younger than a day alone: its row may still be on the way', async () => {
    const store = storeWith({ 'u1/uploading': FRESH })
    await sweepOrphanObjects({ objects: store, referenced: referencedBy([]) }, NOW)
    expect(store.objects.has('u1/uploading')).toBe(true)
  })

  it('stops after its page budget and goes on from there the next run', async () => {
    const total = ORPHAN_SWEEP_PAGE_SIZE * ORPHAN_SWEEP_MAX_PAGES + 3
    const store = storeWith(Object.fromEntries(Array.from({ length: total }, (_, i) => [`u/${String(i).padStart(6, '0')}`, OLD])))
    const first = await sweepOrphanObjects({ objects: store, referenced: referencedBy([]) }, NOW)
    expect(first.removed).toBe(total - 3)
    expect(first.nextPageToken).toBeDefined()
    const second = await sweepOrphanObjects({ objects: store, referenced: referencedBy([]) }, NOW, first.nextPageToken)
    expect(second).toEqual({ removed: 3, checked: 3 })
    expect(store.objects.size).toBe(0)
  })
})
