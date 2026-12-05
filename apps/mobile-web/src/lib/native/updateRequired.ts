import { useSyncExternalStore } from 'react'

/**
 * The API refused this app version (426, ADR-0122 rule 12). Once refused, the app stays blocked until it is
 * updated: a later request cannot un-refuse it, so there is no way back to false.
 */
let required = false
const listeners = new Set<() => void>()

export function reportUpdateRequired(): void {
  if (required) return
  required = true
  for (const listener of listeners) listener()
}

export function isUpdateRequired(): boolean {
  return required
}

/** Test seam: the store is module state. */
export function resetUpdateRequired(): void {
  required = false
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useUpdateRequired(): boolean {
  return useSyncExternalStore(subscribe, isUpdateRequired, () => false)
}
