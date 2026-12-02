import { useEffect, useSyncExternalStore } from 'react'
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
// Read as "signed out", that would send the person to the sign-in and take the dialog away with it; read as
// "loading" while the new session is fetched, it would unmount the screen and lose what the retried action just
// showed. So the session they had is held from the password until the new session has been read.
//
// - `challenge`: the code is still owed. Leaving the dialog now ends the hold, and the true state shows (signed out).
// - `completing`: the code was accepted. The hold ends by itself once a read of the session has settled.
interface SessionHold {
  readonly session: AccountSession
  readonly phase: 'challenge' | 'completing'
  /** In `completing`: a read of the session was seen under way, so a settled answer is the one after the code. */
  readonly readSeen: boolean
}

let sessionHold: SessionHold | null = null
const holdListeners = new Set<() => void>()

function setSessionHold(next: SessionHold | null): void {
  if (sessionHold === next) return
  sessionHold = next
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
  setSessionHold({ session, phase: 'challenge', readSeen: false })
}

/** The dialog is left, or the sign-in was refused: ends a hold whose code is still owed. */
export function abandonSessionHold(): void {
  if (sessionHold?.phase === 'challenge') setSessionHold(null)
}

/** The code was accepted: the hold ends once the new session has been read (the caller starts that read). */
export function completeSessionHold(): void {
  if (sessionHold !== null) setSessionHold({ ...sessionHold, phase: 'completing' })
}

/**
 * What a hold does next, given what the session store shows. `completing` waits for a read that started after the
 * code and has settled; whatever it found (the new session, or none) is then the state the app shows.
 */
export function nextSessionHold(hold: SessionHold | null, store: { readonly hasSession: boolean; readonly reading: boolean }): SessionHold | null {
  if (hold === null || hold.phase === 'challenge') return hold
  if (store.reading) return hold.readSeen ? hold : { ...hold, readSeen: true }
  return store.hasSession || hold.readSeen ? null : hold
}

/** The state the app shows: the read one, except that a held session covers the gap of a re-sign-in. */
export function withHeldSession(state: AccountSessionState, held: AccountSession | null): AccountSessionState {
  if (held === null) return state
  return state.status === 'signed-out' || state.status === 'loading' ? { status: 'signed-in', session: held } : state
}

export function useAccountSession(): UseAccountSessionResult {
  const authClient = useAuthClient()
  const { data, error, isPending, isRefetching, refetch } = authClient.useSession()
  const hold = useSyncExternalStore(subscribeToHold, () => sessionHold, () => null)
  const reading = isPending || isRefetching
  useEffect(() => {
    setSessionHold(nextSessionHold(sessionHold, { hasSession: data !== null, reading }))
  }, [hold, data, reading])
  return {
    state: withHeldSession(deriveAccountSessionState(data, error, isPending), hold?.session ?? null),
    retry: refetch,
  }
}
