import type { ObjectStore } from './object-store.js'

/** An object younger than this may be one whose row is still being written (upload, guest move): it is left alone. */
export const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000
export const ORPHAN_SWEEP_PAGE_SIZE = 500
/** Pages per run: 10 000 objects an hour per process; a larger bucket is covered over several runs. */
export const ORPHAN_SWEEP_MAX_PAGES = 20

export interface OrphanSweepDeps {
  readonly objects: ObjectStore
  /** Which of the given keys a receipt file row still names. */
  readonly referenced: (keys: readonly string[]) => Promise<ReadonlySet<string>>
}

export interface OrphanSweepRun {
  readonly removed: number
  readonly checked: number
  /** Where the next run goes on; absent when this one reached the end of the bucket. */
  readonly nextPageToken?: string | undefined
}

/**
 * Removes objects no receipt file row names any more (ADR-0123 §5): what an upload, a guest move or a deletion
 * left behind when the bucket or the database failed between its two writes. The writes are ordered so a row
 * never points at a removed object; an object without a row is unreadable anyway (its IV and tag are in the row),
 * this only stops it from costing storage and from outliving the data it held (Art. 5 (1) e DSGVO).
 */
export async function sweepOrphanObjects(deps: OrphanSweepDeps, now: Date, pageToken?: string): Promise<OrphanSweepRun> {
  const cutoff = now.getTime() - ORPHAN_MIN_AGE_MS
  let token = pageToken
  let removed = 0
  let checked = 0
  for (let page = 0; page < ORPHAN_SWEEP_MAX_PAGES; page += 1) {
    const listed = await deps.objects.list({ pageSize: ORPHAN_SWEEP_PAGE_SIZE, pageToken: token })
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
    token = listed.nextPageToken
    if (token === undefined) return { removed, checked }
  }
  return { removed, checked, nextPageToken: token }
}

/** The sweep as the lifecycle sweeps run it (orphan-object-sweep.prisma.ts): each run goes on where the last one stopped. */
export interface OrphanObjectSweep {
  run(now: Date): Promise<{ removed: number; checked: number }>
}

export const ORPHAN_OBJECT_SWEEP = Symbol('ORPHAN_OBJECT_SWEEP')
