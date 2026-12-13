import { SetMetadata } from '@nestjs/common'
import type { BetterAuthBundle } from './auth.tokens.js'

/**
 * A second factor is mandatory for every account that signs in with a password (REQ-007, ADR-0117).
 * `UserContextGuard` refuses an account without one on every `/v1` route that does not carry
 * {@link AllowWithoutSecondFactor}, with this code, so the web app sends the person to the setup.
 */
export const SECOND_FACTOR_SETUP_REQUIRED_CODE = 'SECOND_FACTOR_SETUP_REQUIRED'

export const ALLOW_WITHOUT_SECOND_FACTOR = 'steuereule:allowWithoutSecondFactor'

/**
 * A route an account without a second factor may still call: the status the setup screen reads and deleting the
 * account (a person who does not want to set it up must be able to leave). Everything else is refused.
 */
export const AllowWithoutSecondFactor = (): MethodDecorator => SetMetadata(ALLOW_WITHOUT_SECOND_FACTOR, true)

/** The provider id better-auth gives the account row that holds a password. */
const CREDENTIAL_PROVIDER = 'credential'

interface AccountsLookup {
  readonly internalAdapter: {
    findAccounts(userId: string): Promise<ReadonlyArray<{ providerId: string }>>
    findUserById(userId: string): Promise<{ twoFactorEnabled?: boolean | null } | null>
  }
}

async function authContext(betterAuth: BetterAuthBundle): Promise<AccountsLookup> {
  return (await (betterAuth.auth as unknown as { $context: Promise<AccountsLookup> }).$context)
}

export interface SecondFactorStatus {
  /** Whether the account has TOTP switched on. */
  readonly enabled: boolean
  /**
   * Whether the account must have one: it has a password. An account that signs in only through Google or
   * Apple has none, the two-factor plugin cannot enrol it (it asks for the password) and its sign-in does not
   * use the plugin's challenge. ADR-0117 retains provider access until a verified passkey and offline
   * recovery are confirmed. Provider retirement is enforced at sign-in, separately from TOTP.
   */
  readonly required: boolean
}

/**
 * The account's second-factor state. `knownEnabled` is the flag the caller already read from the session; without
 * it the user row is read. The credential lookup is only made for an account without the factor, which is the
 * rare case once the rule is in force.
 */
export async function secondFactorStatus(betterAuth: BetterAuthBundle, userId: string, knownEnabled?: boolean): Promise<SecondFactorStatus> {
  const context = await authContext(betterAuth)
  const enabled = knownEnabled ?? (await context.internalAdapter.findUserById(userId))?.twoFactorEnabled === true
  if (enabled) return { enabled: true, required: true }
  const accounts = await context.internalAdapter.findAccounts(userId)
  return { enabled: false, required: accounts.some((account) => account.providerId === CREDENTIAL_PROVIDER) }
}
