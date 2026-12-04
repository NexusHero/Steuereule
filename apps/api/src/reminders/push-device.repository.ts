import type { NativePlatform } from '@steuereule/core'

export const PUSH_DEVICE_REPOSITORY = Symbol('PUSH_DEVICE_REPOSITORY')

export interface PushDeviceRecord {
  readonly platform: NativePlatform
  readonly token: string
}

/**
 * The devices of an account that take pushes (ADR-0122 rule 11). One token is one device is one account: registering
 * a token another account holds takes it over (a phone that signs in as someone else must not keep ringing for the
 * first one).
 */
export interface PushDeviceRepository {
  /** Idempotent: the same token again only refreshes `lastSeenAt` (and the platform). */
  register(userId: string, token: string, platform: NativePlatform, at: Date): Promise<void>
  /** Sign-out of this device: removes the account's own row of this token. */
  remove(userId: string, token: string): Promise<void>
  /** The reminder run's read: every device of the account. */
  listForUser(userId: string): Promise<PushDeviceRecord[]>
  /** The provider reported the token invalid: gone, whichever account held it. */
  removeToken(token: string): Promise<void>
}
