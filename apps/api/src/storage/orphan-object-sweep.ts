import type { ObjectStore } from './object-store.js'

/** An object younger than this may be one whose row is still being written (upload, guest move): it is left alone. */
export const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000
export const ORPHAN_SWEEP_PAGE_SIZE = 500
/** Pages per run: 10 000 objects an hour; a larger bucket is covered over several runs, from the stored position. */
export const ORPHAN_SWEEP_MAX_PAGES = 20

export interface OrphanSweepDeps {
  readonly objects: ObjectStore
  /** Which of the given keys a receipt file row still names. */
  readonly referenced: (keys: readonly string[]) => Promise<ReadonlySet<string>>
}

export interface OrphanSweepRun {
  readonly removed: number
  readonly checked: number
  /** Where the next run starts; absent when this one reached the end of the bucket and the next starts at the beginning. */
  readonly resumeAfter?: string | undefined
}

/**
 * Removes objects no receipt file row names any more (ADR-0123 §5): what an upload, a guest move or a deletion
 * left behind when the bucket or the database failed between its two writes. The writes are ordered so a row
 * never points at a removed object; an object without a row is unreadable anyway (its IV and tag are in the row),
 * this only stops it from costing storage and from outliving the data it held (Art. 5 (1) e DSGVO).
 *
 * A run starts after `startAfter` and checks at most its page budget. The position it answers is a short prefix of
 * the last key it checked (see {@link resumePosition}), so what is stored between runs names no user.
 */
export async function sweepOrphanObjects(deps: OrphanSweepDeps, now: Date, startAfter?: string): Promise<OrphanSweepRun> {
  const cutoff = now.getTime() - ORPHAN_MIN_AGE_MS
  let after = startAfter
  let removed = 0
  let checked = 0
  for (let page = 0; page < ORPHAN_SWEEP_MAX_PAGES; page += 1) {
    const listed = await deps.objects.list({ pageSize: ORPHAN_SWEEP_PAGE_SIZE, startAfter: after })
    const old = listed.objects.filter((object) => object.lastModified.getTime() < cutoff).map((object) => object.key)
    checked += listed.objects.length
    if (old.length > 0) {
      const kept = await deps.referenced(old)
      for (const key of old) {
        if (kept.has(key)) continue
        await deps.objects.delete(key)
        removed += 1
      }
    }
    const last = listed.objects.at(-1)?.key
    if (!listed.truncated || last === undefined) return { removed, checked }
    after = last
  }
  return { removed, checked, ...(after !== undefined ? { resumeAfter: resumePosition(after, startAfter) } : {}) }
}

/** The fewest characters a stored position keeps: two characters of an id name nobody, and few keys share them. */
export const RESUME_PREFIX_MIN = 2

/**
 * The shortest prefix of `lastKey`, at least {@link RESUME_PREFIX_MIN} characters, that sorts after `previous`: the
 * next run starts there. It goes back over the keys under that prefix it already checked (about one in 3 800 of a
 * bucket of random ids), and in exchange the stored position is a couple of characters, not a user id. It always
 * sorts after `previous`, so the runs move through the whole bucket; a prefix that holds more keys than one run's
 * budget is walked a character deeper each run.
 */
export function resumePosition(lastKey: string, previous: string | undefined): string {
  for (let length = Math.min(RESUME_PREFIX_MIN, lastKey.length); length <= lastKey.length; length += 1) {
    const prefix = lastKey.slice(0, length)
    if (previous === undefined || prefix > previous) return prefix
  }
  return lastKey
}

/** The sweep as the lifecycle sweeps run it (orphan-object-sweep.prisma.ts): each run goes on where the last one stopped. */
export interface OrphanObjectSweep {
  run(now: Date): Promise<{ removed: number; checked: number }>
}

export const ORPHAN_OBJECT_SWEEP = Symbol('ORPHAN_OBJECT_SWEEP')
