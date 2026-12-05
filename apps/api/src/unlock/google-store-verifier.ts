import { GoogleAccessTokens, type GoogleServiceAccount } from '../common/google-service-account.js'
import type { SchedulerTokenVerifier } from '../auth/scheduler-token.js'
import { StoreUnavailableError, StoreVerificationError, type StoreNotification, type StoreNotificationReader, type StoreVerifier, type VerifiedStorePurchase } from './store-verifier.js'

export interface GoogleStoreConfig {
  /** The app's package name on Google Play (GOOGLE_PLAY_PACKAGE_NAME). */
  readonly packageName: string
  readonly account: GoogleServiceAccount
}

const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher'
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications'

type Fetch = typeof fetch

interface ProductPurchase {
  purchaseState?: number
  consumptionState?: number
  purchaseType?: number
  orderId?: string
  /** The quantity not refunded yet; 0 once the purchase was refunded in full. Absent in older answers. */
  refundableQuantity?: number
  obfuscatedExternalAccountId?: string
}

/**
 * Google Play as a purchase verifier (ADR-0122 rule 7): the purchase token the app hands over is asked of
 * `purchases.products.get` with our service account for the product of the intent; the answer says whether it was
 * purchased, for which order and for which account token. After the unlock is stored, the purchase is consumed, so
 * the same product can be bought again for the next tax year. Server notifications come as Pub/Sub pushes whose OIDC
 * token is checked like the scheduler's.
 */
export class GoogleStoreVerifier implements StoreVerifier, StoreNotificationReader {
  private readonly tokens: GoogleAccessTokens

  constructor(
    private readonly config: GoogleStoreConfig,
    private readonly pushAuth: SchedulerTokenVerifier | null,
    private readonly fetchImpl: Fetch = fetch,
    tokens?: GoogleAccessTokens,
  ) {
    this.tokens = tokens ?? new GoogleAccessTokens(config.account, PLAY_SCOPE, fetchImpl)
  }

  private url(productId: string, purchaseToken: string, suffix = ''): string {
    return `${API}/${encodeURIComponent(this.config.packageName)}/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}${suffix}`
  }

  private async call(url: string, method: 'GET' | 'POST'): Promise<Response> {
    try {
      return await this.fetchImpl(url, { method, headers: { authorization: `Bearer ${await this.tokens.token()}` }, signal: AbortSignal.timeout(10_000) })
    } catch (error) {
      throw new StoreUnavailableError('Google Play could not be reached.', { cause: error })
    }
  }

  private async fetchPurchase(purchaseToken: string, productId: string): Promise<ProductPurchase> {
    const response = await this.call(this.url(productId, purchaseToken), 'GET')
    if (response.status === 404 || response.status === 400 || response.status === 410) throw new StoreVerificationError('Google Play does not know this purchase.')
    if (!response.ok) throw new StoreUnavailableError(`Google Play answered ${response.status}.`)
    return (await response.json()) as ProductPurchase
  }

  async verifyPurchase(purchaseToken: string, expectedProductId: string): Promise<VerifiedStorePurchase> {
    const purchase = await this.fetchPurchase(purchaseToken, expectedProductId)
    if (typeof purchase.orderId !== 'string' || purchase.orderId === '') throw new StoreVerificationError('The purchase has no order.')
    return {
      transactionRef: `google:${purchase.orderId}`,
      productId: expectedProductId,
      accountToken: purchase.obfuscatedExternalAccountId?.toLowerCase() ?? null,
      // 0 purchased, 1 canceled, 2 pending: only a purchased one is money in. Google does not document that a refund
      // changes purchaseState; a full refund leaves no refundable quantity, so that is read as withdrawn as well.
      state: purchase.purchaseState === 0 && purchase.refundableQuantity !== 0 ? 'purchased' : 'revoked',
      // purchaseType 0 is a purchase made with a license-test account.
      test: purchase.purchaseType === 0,
      amountCents: null,
    }
  }

  async completePurchase(purchaseToken: string, expectedProductId: string): Promise<void> {
    const purchase = await this.fetchPurchase(purchaseToken, expectedProductId)
    if (purchase.consumptionState === 1) return
    const response = await this.call(this.url(expectedProductId, purchaseToken, ':consume'), 'POST')
    if (!response.ok) throw new StoreUnavailableError(`Google Play could not consume the purchase (${response.status}).`)
  }

  async readNotification(rawBody: Buffer, authorization: string | undefined): Promise<StoreNotification> {
    if (this.pushAuth === null || !(await this.pushAuth.verify(authorization))) throw new StoreVerificationError('The push is not signed by the Pub/Sub service account.')
    let data: { packageName?: unknown; voidedPurchaseNotification?: { orderId?: unknown; productType?: unknown } }
    try {
      const message = (JSON.parse(rawBody.toString('utf8')) as { message?: { data?: unknown } }).message
      if (typeof message?.data !== 'string') throw new Error('no data')
      data = JSON.parse(Buffer.from(message.data, 'base64').toString('utf8'))
    } catch {
      throw new StoreVerificationError('The Pub/Sub message is unreadable.')
    }
    if (data.packageName !== this.config.packageName) throw new StoreVerificationError('The notification is for another app.')
    const voided = data.voidedPurchaseNotification
    // productType 1: a one-time product. A refund, a chargeback or a cancellation voids it.
    if (voided === undefined || voided.productType !== 1 || typeof voided.orderId !== 'string' || voided.orderId === '') return { kind: 'ignored' }
    return { kind: 'revoked', transactionRef: `google:${voided.orderId}` }
  }
}
