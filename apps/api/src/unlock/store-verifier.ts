import type { NativePlatform } from '@steuereule/core'

export const STORE_VERIFIERS = Symbol('STORE_VERIFIERS')

/** What a verified store purchase says (ADR-0122 rules 7-8), read from the store's own signed answer. */
export interface VerifiedStorePurchase {
  /** The store's transaction as the unlock row keys it: `apple:<transactionId>` or `google:<orderId>`. Unique per purchase. */
  readonly transactionRef: string
  readonly productId: string
  /** What the app handed the store as the account token (StoreKaufabsicht.id): `appAccountToken` / `obfuscatedAccountId`. */
  readonly accountToken: string | null
  /** `purchased`, or `revoked` (refunded or revoked by the store already). */
  readonly state: 'purchased' | 'revoked'
  /** A sandbox or license-tester purchase: no money moved. */
  readonly test: boolean
  /** What was paid, in cents, when the store says it; null otherwise. */
  readonly amountCents: number | null
}

/** The store does not accept the purchase: forged, wrong app, wrong product, not purchased. The caller gets a 422. */
export class StoreVerificationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'StoreVerificationError'
  }
}

/** The store could not be asked right now: the caller gets a 503 and the app tries again. */
export class StoreUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'StoreUnavailableError'
  }
}

/** A store's notice that a purchase is withdrawn (refund, revoke). Everything else it sends is ignored. */
export type StoreNotification = { readonly kind: 'revoked'; readonly transactionRef: string } | { readonly kind: 'ignored' }

/**
 * One store behind one port (ADR-0122 rule 7): Apple's App Store Server API and Google Play's Developer API are
 * reached only through it. `transaction` is the StoreKit 2 signed transaction (JWS) on iOS and the Play purchase
 * token on Android.
 */
export interface StoreVerifier {
  verifyPurchase(transaction: string, expectedProductId: string): Promise<VerifiedStorePurchase>
  /**
   * After the unlock is stored: the step the store wants of a delivered purchase (Play: consume, so the product can
   * be bought again for the next tax year). Failing here must not undo the unlock; it is tried again with the next call.
   */
  completePurchase(transaction: string, expectedProductId: string): Promise<void>
}

/** A verifier of a platform that also reads that platform's server notifications. */
export interface StoreNotificationReader {
  /** Authenticates and reads one notification; throws `StoreVerificationError` when it is not the store's. */
  readNotification(rawBody: Buffer, authorization: string | undefined): Promise<StoreNotification>
}

export type StoreVerifiers = Readonly<Partial<Record<NativePlatform, StoreVerifier & StoreNotificationReader>>>

/** Test replacement: the "transaction" is `fake:<transactionId>:<productId>:<accountToken>[:revoked|:test]`. */
export class FakeStoreVerifier implements StoreVerifier, StoreNotificationReader {
  readonly completed: string[] = []

  constructor(private readonly platform: NativePlatform) {}

  async verifyPurchase(transaction: string): Promise<VerifiedStorePurchase> {
    const [marker, id, productId, accountToken, flag] = transaction.split(':')
    if (marker !== 'fake' || !id || !productId) throw new StoreVerificationError('not a fake transaction')
    return {
      transactionRef: `${this.platform === 'ios' ? 'apple' : 'google'}:${id}`,
      productId,
      accountToken: accountToken || null,
      state: flag === 'revoked' ? 'revoked' : 'purchased',
      test: flag === 'test',
      amountCents: null,
    }
  }

  async completePurchase(transaction: string): Promise<void> {
    this.completed.push(transaction)
  }

  /** `{"revoke":"<transactionId>"}` withdraws a purchase; any other JSON is ignored. The header must be `fake-store-signature`. */
  async readNotification(rawBody: Buffer, authorization: string | undefined): Promise<StoreNotification> {
    if (authorization !== 'fake-store-signature') throw new StoreVerificationError('invalid fake store signature')
    const parsed = JSON.parse(rawBody.toString('utf8')) as { revoke?: unknown }
    return typeof parsed.revoke === 'string' ? { kind: 'revoked', transactionRef: `${this.platform === 'ios' ? 'apple' : 'google'}:${parsed.revoke}` } : { kind: 'ignored' }
  }
}
