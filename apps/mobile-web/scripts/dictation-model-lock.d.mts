// Types of the parts of dictation-model-lock.mjs its test imports.
export interface LockEntry {
  readonly path: string
  readonly size: number
  readonly sha256: string
}

/** `meta` is an entry of the Hub tree listing (`path`, `size`, `lfs`). */
export function lockEntry(path: string, meta: { readonly path?: unknown; readonly size?: unknown } | undefined, sha256: unknown): LockEntry

export function renderLock(repo: string, revision: string, entries: readonly LockEntry[]): string
