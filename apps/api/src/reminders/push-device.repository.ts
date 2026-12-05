import type { NativePlatform } from '@steuereule/core'

export const PUSH_DEVICE_REPOSITORY = Symbol('PUSH_DEVICE_REPOSITORY')

export interface PushDeviceRecord {
  readonly platform: NativePlatform
  readonly token: string
}

/**
 * The devices of an account that take pushes (ADR-0122 rule 11). A row belongs to one account and is bound to the
 * session that registered it: it ends with that session (sign-out, revocation, expiry). Registering a token touches
 * only the caller's own row; another account's row of the same token is out of reach and ends with its own session.
 */
export interface PushDeviceRepository {
  /** Idempotent: the same token again refreshes `lastSeenAt` and the platform and binds the row to `sessionId`. */
  register(userId: string, sessionId: string, token: string, platform: NativePlatform, at: Date): Promise<void>
  /** Sign-out of this device: removes the account's own row of this token. */
  remove(userId: string, token: string): Promise<void>
  /** The reminder run's read: the devices of the account whose session is alive at `now`; the others are removed. */
  listForUser(userId: string, now: Date): Promise<PushDeviceRecord[]>
  /** The provider reported the token invalid: gone, whichever account held it. */
  removeToken(token: string): Promise<void>
}
