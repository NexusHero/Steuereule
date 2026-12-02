import { useSyncExternalStore } from 'react'
import { useAuthClient } from './AuthClientProvider'
import type { AppAuthClient } from './auth-client'
import { classifyByStatus, type FailureReason, type MaybeHttpStatus } from '../net/failure-reason'

export type AccountSession = NonNullable<ReturnType<AppAuthClient['useSession']>['data']>

export type AccountSessionState =
  | { readonly status: 'loading' }
  | { readonly status: 'signed-in'; readonly session: AccountSession }
  | { readonly status: 'signed-out' }
  | { readonly status: 'unknown'; readonly reason: FailureReason }

export interface UseAccountSessionResult {
  readonly state: AccountSessionState
  readonly retry: () => Promise<void>
}

export function deriveAccountSessionState(data: AccountSession | null, error: unknown, isPending: boolean): AccountSessionState {
  if (isPending) return { status: 'loading' }
  if (data !== null) return { status: 'signed-in', session: data }
  if (error) {
    const httpStatus = extractStatus(error)
    if (httpStatus === 401) return { status: 'signed-out' }
    return { status: 'unknown', reason: classifyByStatus(httpStatus) }
  }
  return { status: 'signed-out' }
}

function extractStatus(error: unknown): MaybeHttpStatus {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined
  const status = (error as { status: unknown }).status
  return typeof status === 'number' ? status : undefined
}

// The step-up of an account with a second factor signs in again in place (`SecondFactorReSignIn`). Between the
// password and the code the browser holds no session: better-auth swaps the session cookie for the challenge.
// Read as "signed out", that would send the person to the sign-in and take the dialog away with it. So for the
// time of the challenge the session they had is held. It is released when the code is accepted and the new session
// is read, or when the dialog is left, and then the true state shows again (signed out, if they gave up).
let heldSession: AccountSession | null = null
const holdListeners = new Set<() => void>()

function setHeldSession(session: AccountSession | null): void {
  if (heldSession === session) return
  heldSession = session
  for (const listener of holdListeners) listener()
}

function subscribeToHold(listener: () => void): () => void {
  holdListeners.add(listener)
  return () => {
    holdListeners.delete(listener)
  }
}

/** Holds `session` as the signed-in state while its owner answers the second-factor challenge of a step-up. */
export function holdSessionForReSignIn(session: AccountSession): void {
  setHeldSession(session)
}

export function releaseSessionHold(): void {
  setHeldSession(null)
}

/** The state the app shows: the read one, except that a held session covers the gap of a re-sign-in. */
export function withHeldSession(state: AccountSessionState, held: AccountSession | null): AccountSessionState {
  if (held === null) return state
  return state.status === 'signed-out' || state.status === 'loading' ? { status: 'signed-in', session: held } : state
}

export function useAccountSession(): UseAccountSessionResult {
  const authClient = useAuthClient()
  const { data, error, isPending, refetch } = authClient.useSession()
  const held = useSyncExternalStore(subscribeToHold, () => heldSession, () => null)
  return {
    state: withHeldSession(deriveAccountSessionState(data, error, isPending), held),
    retry: refetch,
  }
}
