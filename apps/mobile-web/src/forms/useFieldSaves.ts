import { useCallback, useRef } from 'react'
import { usePendingMutations, type PendingMutationsOptions } from './usePendingMutations'

// A late response for a replaced value must not hide a failure of its replacement (WEB-12).
// A serial patch queue instead owns several fields, and knows which ones still need a retry.
export function useFieldSaves(options?: PendingMutationsOptions) {
  const saves = usePendingMutations(options)
  const { track, clearSaveError } = saves
  const failed = useRef(new Set<string>())
  const latest = useRef(new Map<string, Promise<unknown>>())

  const trackField = useCallback(
    (field: string, promise: Promise<unknown>, queue?: { hasFailures(): boolean }) => {
      if (!queue) latest.current.set(field, promise)
      track(
        promise.then(
          () => {
            if (!queue && latest.current.get(field) !== promise) return
            latest.current.delete(field)
            if (queue?.hasFailures()) return
            if (failed.current.delete(field) && failed.current.size === 0) clearSaveError()
          },
          (error: unknown) => {
            if (!queue && latest.current.get(field) !== promise) return
            latest.current.delete(field)
            failed.current.add(field)
            throw error
          },
        ),
      )
    },
    [track, clearSaveError],
  )
  return { trackField, flushThen: saves.flushThen, saveFailed: saves.saveFailed, saveError: saves.saveError }
}
