import { createSign, type X509Certificate } from 'node:crypto'
import { verifyAppleJws } from './apple-jws.js'
import { StoreUnavailableError, StoreVerificationError, type StoreNotification, type StoreNotificationReader, type StoreVerifier, type VerifiedStorePurchase } from './store-verifier.js'

export interface AppleStoreConfig {
  /** App Store Connect: the issuer id of the API key (APPLE_IAP_ISSUER_ID). */
  readonly issuerId: string
  /** The key id of the In-App Purchase key (APPLE_IAP_KEY_ID). */
  readonly keyId: string
  /** The .p8 key (APPLE_IAP_PRIVATE_KEY). */
  readonly privateKey: string
  /** The app's bundle id (APPLE_BUNDLE_ID). */
  readonly bundleId: string
}

type Fetch = typeof fetch

/** Notification types that withdraw the purchase (App Store Server Notifications V2). */
const WITHDRAWING = new Set(['REFUND', 'REVOKE'])

const str = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)

/**
 * The App Store as a purchase verifier (ADR-0122 rule 7): the signed transaction the app hands over is checked against
 * Apple's root (`apple-jws.ts`), the app (bundle id) and the environment; then the transaction is fetched by its id from
 * the App Store Server API with our own key, so the state we act on (a refund, a revocation) is Apple's current one and
 * not what a stale copy in the app says. Consumable products need no further step on iOS.
 */
export class AppleStoreVerifier implements StoreVerifier, StoreNotificationReader {
  constructor(
    private readonly config: AppleStoreConfig,
    private readonly fetchImpl: Fetch = fetch,
    private readonly now: () => Date = () => new Date(),
    private readonly root?: X509Certificate,
  ) {}

  async verifyPurchase(transaction: string): Promise<VerifiedStorePurchase> {
    const signed = this.transactionOf(transaction)
    const environment = signed.environment
    // The transaction in the app is a claim; Apple's own record by id is the state (revocation, current owner of the token).
    const current = await this.fetchTransaction(signed.transactionId, environment)
    return this.purchaseOf(current)
  }

  async completePurchase(): Promise<void> {
    // A consumable of StoreKit 2 is finished by the app (`transaction.finish()`); the server has nothing to acknowledge.
  }

  async readNotification(rawBody: Buffer): Promise<StoreNotification> {
    let signedPayload: unknown
    try {
      signedPayload = (JSON.parse(rawBody.toString('utf8')) as { signedPayload?: unknown }).signedPayload
    } catch {
      throw new StoreVerificationError('The notification is not JSON.')
    }
    if (typeof signedPayload !== 'string') throw new StoreVerificationError('The notification has no signed payload.')
    const payload = verifyAppleJws(signedPayload, this.now(), this.root)
    const data = payload.data as { bundleId?: unknown; signedTransactionInfo?: unknown } | undefined
    if (data?.bundleId !== this.config.bundleId) throw new StoreVerificationError('The notification is for another app.')
    if (typeof payload.notificationType !== 'string' || !WITHDRAWING.has(payload.notificationType)) return { kind: 'ignored' }
    if (typeof data.signedTransactionInfo !== 'string') throw new StoreVerificationError('The notification names no transaction.')
    return { kind: 'revoked', transactionRef: this.purchaseOf(this.transactionOf(data.signedTransactionInfo)).transactionRef }
  }

  /** A signed transaction of this app, verified against the chain, as its fields. */
  private transactionOf(jws: string): Record<string, unknown> & { transactionId: string; environment: string } {
    const payload = verifyAppleJws(jws, this.now(), this.root)
    if (payload.bundleId !== this.config.bundleId) throw new StoreVerificationError('The transaction is for another app.')
    const transactionId = str(payload.transactionId)
    const environment = str(payload.environment)
    if (transactionId === undefined || environment === undefined) throw new StoreVerificationError('The transaction names no id or environment.')
    return { ...payload, transactionId, environment }
  }

  private purchaseOf(payload: Record<string, unknown> & { transactionId: string; environment: string }): VerifiedStorePurchase {
    const productId = str(payload.productId)
    if (productId === undefined) throw new StoreVerificationError('The transaction names no product.')
    if (payload.environment !== 'Production' && payload.environment !== 'Sandbox') throw new StoreVerificationError('The transaction is neither production nor sandbox.')
    // `price` is in milli-units of `currency`: 3499 cents are 34990.
    const amountCents = typeof payload.price === 'number' && payload.currency === 'EUR' ? Math.round(payload.price / 10) : null
    return {
      transactionRef: `apple:${payload.transactionId}`,
      productId,
      accountToken: str(payload.appAccountToken)?.toLowerCase() ?? null,
      state: payload.revocationDate === undefined ? 'purchased' : 'revoked',
      test: payload.environment === 'Sandbox',
      amountCents,
    }
  }

  private serverApiToken(): string {
    const issued = Math.floor(this.now().getTime() / 1000)
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${encode({ alg: 'ES256', kid: this.config.keyId, typ: 'JWT' })}.${encode({ iss: this.config.issuerId, iat: issued, exp: issued + 1800, aud: 'appstoreconnect-v1', bid: this.config.bundleId })}`
    return `${unsigned}.${createSign('SHA256').update(unsigned).sign({ key: this.config.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
  }

  private async fetchTransaction(transactionId: string, environment: string): Promise<Record<string, unknown> & { transactionId: string; environment: string }> {
    const host = environment === 'Sandbox' ? 'api.storekit-sandbox.itunes.apple.com' : 'api.storekit.itunes.apple.com'
    let response: Response
    try {
      response = await this.fetchImpl(`https://${host}/inApps/v1/transactions/${encodeURIComponent(transactionId)}`, { headers: { authorization: `Bearer ${this.serverApiToken()}` }, signal: AbortSignal.timeout(10_000) })
    } catch (error) {
      throw new StoreUnavailableError('The App Store could not be reached.', { cause: error })
    }
    // 404: Apple has no such transaction. 401: our key is refused, which is ours to fix, not the buyer's fault.
    if (response.status === 404 || response.status === 400) throw new StoreVerificationError('The App Store does not know this transaction.')
    if (!response.ok) throw new StoreUnavailableError(`The App Store answered ${response.status}.`)
    const signed = ((await response.json()) as { signedTransactionInfo?: unknown }).signedTransactionInfo
    if (typeof signed !== 'string') throw new StoreUnavailableError('The App Store answer holds no transaction.')
    const current = this.transactionOf(signed)
    if (current.transactionId !== transactionId) throw new StoreVerificationError('The App Store answered for another transaction.')
    return current
  }
}
