import { createContext, useContext, useLayoutEffect, useRef } from 'react'

type Commit = () => boolean
/** Validate every edit, including the fields after the first invalid input. */
export function commitAll(edits: ReadonlySet<Commit>) {
  let valid = true
  for (const commit of edits) if (!commit()) valid = false
  return valid
}

export const CertificateEdits = createContext<Set<Commit> | null>(null)

/** A focused input may never blur before the sheet or interview closes. Only user edits are held. */
export function useCertificateEdit(send: Commit) {
  const edits = useContext(CertificateEdits)
  const dirty = useRef(false)
  const markEdited = () => { dirty.current = true }
  function commit() {
    if (!dirty.current) return true
    if (!send()) return false
    dirty.current = false
    return true
  }
  useLayoutEffect(() => {
    edits?.add(commit)
    return () => { edits?.delete(commit) }
  })
  return { markEdited, commit, dirty, cancel: () => { dirty.current = false } }
}

/**
 * Serialize overlapping patches. A correction supersedes the earlier value, including when a
 * single action fills several fields. On retry send only the fields that still failed.
 */
export function patchQueue<T extends object>() {
  let tail = Promise.resolve()
  const failed: Partial<T> = {}
  function schedule(getPatch: () => T | undefined, send: (data: T) => Promise<unknown>) {
    const next = tail.then(async () => {
      const patch = getPatch()
      if (!patch) return
      try {
        await send(patch)
        for (const key of Object.keys(patch) as Array<keyof T>) delete failed[key]
      } catch (error) {
        Object.assign(failed, patch)
        throw error
      }
    })
    tail = next.catch(() => {})
    return next
  }

  return {
    hasFailures: () => Object.keys(failed).length > 0,
    enqueue: (patch: T, send: (data: T) => Promise<unknown>) => schedule(() => patch, send),
    retry(send: (data: T) => Promise<unknown>) {
      if (Object.keys(failed).length === 0) return
      // An edit queued before leaving may already have fixed some of these fields.
      return schedule(() => Object.keys(failed).length ? { ...failed } as T : undefined, send)
    },
  }
}
