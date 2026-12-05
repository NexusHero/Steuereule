import { describe, expect, it } from 'vitest'
import { ORPHAN_MIN_AGE_MS, ORPHAN_SWEEP_MAX_PAGES, ORPHAN_SWEEP_PAGE_SIZE, resumePosition, sweepOrphanObjects } from '../src/storage/orphan-object-sweep.js'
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
    const store = storeWith({ 'u1/r1/kept': OLD, 'u1/r2/orphan': OLD, 'u2/r3/orphan': OLD })
    const run = await sweepOrphanObjects({ objects: store, referenced: referencedBy(['u1/r1/kept']) }, NOW)
    expect([...store.objects.keys()]).toEqual(['u1/r1/kept'])
    expect(run).toEqual({ removed: 2, checked: 3 })
  })

  it('leaves an object younger than a day alone: its row may still be on the way', async () => {
    const store = storeWith({ 'u1/r1/uploading': FRESH })
    await sweepOrphanObjects({ objects: store, referenced: referencedBy([]) }, NOW)
    expect(store.objects.has('u1/r1/uploading')).toBe(true)
  })

  it('stops after its page budget and goes on from there the next run', async () => {
    const budget = ORPHAN_SWEEP_PAGE_SIZE * ORPHAN_SWEEP_MAX_PAGES
    const keys = Array.from({ length: budget + 3 }, (_, i) => `${String(i).padStart(6, '0')}/r/w`)
    const named = keys.filter((_, i) => i % 2 === 0)
    const store = storeWith(Object.fromEntries(keys.map((key) => [key, OLD])))
    const first = await sweepOrphanObjects({ objects: store, referenced: referencedBy(named) }, NOW)
    expect(first.checked).toBe(budget)
    expect(first.resumeAfter).toBeDefined()
    // The stored position is a short prefix, never a whole key with its user id.
    expect(first.resumeAfter!.length).toBeLessThan(keys[0]!.length)

    const second = await sweepOrphanObjects({ objects: store, referenced: referencedBy(named) }, NOW, first.resumeAfter)
    expect(second.resumeAfter).toBeUndefined()
    expect([...store.objects.keys()].sort()).toEqual([...named].sort())
  })

  it('reaches the end of a bucket larger than many runs, whatever the keys look like', async () => {
    const keys = Array.from({ length: ORPHAN_SWEEP_PAGE_SIZE * ORPHAN_SWEEP_MAX_PAGES * 3 + 7 }, (_, i) => `same-prefix-${String(i).padStart(7, '0')}/r/w`)
    const store = storeWith(Object.fromEntries(keys.map((key) => [key, OLD])))
    let position: string | undefined
    let runs = 0
    do {
      position = (await sweepOrphanObjects({ objects: store, referenced: referencedBy([]) }, NOW, position)).resumeAfter
      runs += 1
    } while (position !== undefined && runs < 40)
    expect(store.objects.size).toBe(0)
  })
})

describe('resumePosition', () => {
  it('is the shortest prefix of the last key past the previous position', () => {
    expect(resumePosition('abc123/r/w', undefined)).toBe('ab')
    expect(resumePosition('abc123/r/w', 'ab')).toBe('abc')
    expect(resumePosition('b9x/r/w', 'ab')).toBe('b9')
  })
})
