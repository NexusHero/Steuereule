import { useCallback, useEffect, useRef, useState } from 'react'
import { useLeaveGuard } from './leaveGuard'
import { savePending } from '../../navigation/unsavedWork'

/**
 * Tracks in-flight saves so leaving a mask (`onDone` / `onBack` / closing a sheet / „Später weiter“) waits for
 * pending PUTs.
 *
 * WEB-12: a failed save is visible the moment it fails (`saveError`), not first at „Weiter“. A failed save also
 * keeps the user on the mask once (`saveFailed`), so the value is never lost without them seeing it; pressing
 * again leaves anyway (the server is the source of truth either way).
 */
export interface PendingMutationsOptions {
  /**
   * Starts the saves the mask still holds back before a departure waits — a field changed but not yet left, a
   * debounced save not yet sent. Runs first in every `flushThen`; its saves are tracked like any other.
   */
  readonly flushHeld?: () => void | boolean
  /** A retryable mask keeps the user on the field until its current value has been saved. */
  readonly requireSuccess?: boolean
}

export function usePendingMutations(options: PendingMutationsOptions = {}) {
  const flushHeld = useRef(options.flushHeld)
  flushHeld.current = options.flushHeld
  const leaving = useRef(false)
  const pending = useRef(new Set<Promise<unknown>>())
  const failedSinceLastExit = useRef(false)
  const warned = useRef(false)
  const mounted = useRef(true)
  const [saveFailed, setSaveFailed] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [pendingCount, setPendingCount] = useState(0)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const track = useCallback((promise: Promise<unknown>): void => {
    pending.current.add(promise)
    setPendingCount(pending.current.size)
    // WEB-40: closing the tab while this save is on its way asks first.
    const settledForUnload = savePending()
    void promise
      .then(
        () => undefined,
        (error: unknown) => {
          failedSinceLastExit.current = true
          if (mounted.current) setSaveError(error)
        },
      )
      .finally(() => {
        settledForUnload()
        pending.current.delete(promise)
        if (mounted.current) setPendingCount(pending.current.size)
      })
  }, [])

  /** A later save of the same field succeeded: the notice may go. */
  const clearSaveError = useCallback((): void => {
    failedSinceLastExit.current = false
    warned.current = false
    setSaveError(null)
    setSaveFailed(false)
  }, [])

  const flushThen = useCallback((callback?: () => void): void => {
    if (!callback || leaving.current) return
    if (flushHeld.current?.() === false) return
    const leaveOrWarn = () => {
      leaving.current = false
      if (!mounted.current) return
      if (failedSinceLastExit.current && (!warned.current || options.requireSuccess)) {
        warned.current = true
        if (mounted.current) setSaveFailed(true)
        return
      }
      failedSinceLastExit.current = false
      warned.current = false
      if (mounted.current) {
        setSaveFailed(false)
        setSaveError(null)
      }
      callback()
    }
    if (pending.current.size === 0) {
      leaveOrWarn()
      return
    }
    leaving.current = true
    const drain = async () => {
      do {
        await Promise.allSettled(pending.current)
        if (!mounted.current) return
        if (options.requireSuccess && !failedSinceLastExit.current && flushHeld.current?.() === false) {
          leaving.current = false
          return
        }
      } while (pending.current.size > 0)
      leaveOrWarn()
    }
    void drain()
  }, [options.requireSuccess])

  // WEB-40: the sheet's X / backdrop / Escape and the browser's back wait for these saves too.
  useLeaveGuard(flushThen)

  /** Resolves once every tracked save settled; true when none of them failed since the last exit. */
  const settled = useCallback(async (): Promise<boolean> => {
    await Promise.allSettled(pending.current)
    return !failedSinceLastExit.current
  }, [])

  return { track, flushThen, settled, saveFailed, saveError, clearSaveError, isSaving: pendingCount > 0 }
}
