import { useCallback, useRef } from 'react'
import { usePendingMutations, type PendingMutationsOptions } from './usePendingMutations'

/** Wait for all writes on exit. Only the latest attempt for each field can change its error (WEB-12). */
export function useFieldSaves(options?: PendingMutationsOptions) {
  const saves = usePendingMutations(options)
  const { track, clearSaveError } = saves
  const failed = useRef(new Set<string>())
  const latest = useRef(new Map<string, Promise<unknown>>())

  const trackField = useCallback(
    (field: string, promise: Promise<unknown>) => {
      latest.current.set(field, promise)
      track(
        promise.then(
          () => {
            if (latest.current.get(field) !== promise) return
            latest.current.delete(field)
            if (failed.current.delete(field) && failed.current.size === 0) clearSaveError()
          },
          (error: unknown) => {
            if (latest.current.get(field) !== promise) return
            latest.current.delete(field)
            failed.current.add(field)
            throw error
          },
        ),
      )
    },
    [track, clearSaveError],
  )
  return { ...saves, trackField }
}
