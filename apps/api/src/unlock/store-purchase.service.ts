import { Inject, Injectable, Logger } from '@nestjs/common'
import { STORE_PRODUCT_IDS, type NativePlatform, type StoreUnlockTier } from '@steuereule/core'
import { withSystemDatabaseAccess } from '../common/database-identity.js'
import { ConflictError, InvalidInputError, NotFoundError, UnauthenticatedError, UnavailableError, UnprocessableError } from '../common/domain-error.js'
import { STORE_INTENT_REPOSITORY, StoreTransactionBoundError, type StoreIntentRepository } from './store-intent.repository.js'
import { STORE_VERIFIERS, StoreUnavailableError, StoreVerificationError, type StoreVerifiers } from './store-verifier.js'
import { UnlockService } from './unlock.service.js'
import { UNLOCK_REPOSITORY, type UnlockRepository } from './unlock.repository.js'

export const STORE_TEST_PURCHASES_ALLOWED = Symbol('STORE_TEST_PURCHASES_ALLOWED')

/**
 * The in-app purchase as a further provider of the same unlock (ADR-0122 rules 7-8). The app announces the purchase
 * (`startIntent`), the store sheet runs on the device, and the app hands the store's proof over (`purchase`): the
 * server verifies it with the store itself and then sets the very state a paid Stripe session sets. The app's word is
 * never taken: the product, the account token and the state come out of the store's signed answer.
 */
@Injectable()
export class StorePurchaseService {
  private readonly logger = new Logger(StorePurchaseService.name)

  constructor(
    @Inject(STORE_INTENT_REPOSITORY) private readonly intents: StoreIntentRepository,
    @Inject(STORE_VERIFIERS) private readonly verifiers: StoreVerifiers,
    @Inject(UNLOCK_REPOSITORY) private readonly unlocks: UnlockRepository,
    @Inject(UnlockService) private readonly unlock: UnlockService,
    @Inject(STORE_TEST_PURCHASES_ALLOWED) private readonly testPurchasesAllowed: boolean,
  ) {}

  private verifierOf(platform: NativePlatform) {
    const verifier = this.verifiers[platform]
    if (verifier === undefined) throw new UnavailableError('STORE_NOT_CONFIGURED', 'In-app purchase is not configured for this platform in this environment.')
    return verifier
  }

  /**
   * The same preconditions as the Stripe checkout start: only the tier the year needs, never a paid year again. The
   * intent is reused while no purchase paid it, so a retry does not pile up rows.
   */
  async startIntent(userId: string, taxYear: number, tier: StoreUnlockTier): Promise<{ intentId: string; productId: string }> {
    if (this.verifiers.ios === undefined && this.verifiers.android === undefined) {
      throw new UnavailableError('STORE_NOT_CONFIGURED', 'In-app purchase is not configured in this environment.')
    }
    const required = await this.unlock.requiredTier(userId, taxYear)
    if (required !== tier) {
      throw new ConflictError('STORE_TIER_MISMATCH', 'Für dieses Steuerjahr gilt eine andere Stufe.', { requiredTier: required })
    }
    if ((await this.unlock.status(userId, taxYear)) === 'freigeschaltet') throw new ConflictError('ALREADY_PAID', 'Dieses Steuerjahr ist schon freigeschaltet.')
    const intent = (await this.intents.findOpen(userId, taxYear, tier)) ?? (await this.intents.create(userId, taxYear, tier))
    return { intentId: intent.id, productId: STORE_PRODUCT_IDS[tier] }
  }

  /** Idempotent: the same transaction again is the same answer and no second row; a transaction another intent holds is refused. */
  async purchase(userId: string, platform: NativePlatform, intentId: string, transaction: string, now = new Date()): Promise<{ status: 'freigeschaltet' }> {
    const verifier = this.verifierOf(platform)
    const intent = await this.intents.find(userId, intentId)
    if (intent === null) throw new NotFoundError('STORE_INTENT_UNKNOWN', 'Dieser Kauf wurde nicht angekündigt.')
    const productId = STORE_PRODUCT_IDS[intent.tier]

    let verified
    try {
      verified = await verifier.verifyPurchase(transaction, productId)
    } catch (error) {
      if (error instanceof StoreUnavailableError) throw new UnavailableError('STORE_UNAVAILABLE', 'Der Store konnte gerade nicht gefragt werden. Versuch es gleich noch einmal.')
      if (error instanceof StoreVerificationError) throw new UnprocessableError('STORE_PURCHASE_INVALID', 'Der Store bestätigt diesen Kauf nicht.')
      throw error
    }
    if (verified.productId !== productId) throw new UnprocessableError('STORE_PURCHASE_INVALID', 'Der Store bestätigt diesen Kauf nicht.')
    if (verified.accountToken !== intent.id.toLowerCase()) throw new UnprocessableError('STORE_PURCHASE_INVALID', 'Der Store bestätigt diesen Kauf nicht.')
    if (verified.state !== 'purchased') throw new UnprocessableError('STORE_PURCHASE_REVOKED', 'Dieser Kauf ist nicht (mehr) gültig.')
    if (verified.test && !this.testPurchasesAllowed) throw new UnprocessableError('STORE_TEST_PURCHASE_REFUSED', 'Testkäufe schalten hier nichts frei.')

    try {
      await this.intents.bind(userId, intent.id, verified.transactionRef)
    } catch (error) {
      if (error instanceof StoreTransactionBoundError) throw new ConflictError('STORE_TRANSACTION_BOUND', 'Dieser Kauf gehört zu einer anderen Freischaltung.')
      throw error
    }
    // Unlock rows are written by system paths only: the verified purchase is the proof, not the request.
    await withSystemDatabaseAccess('store-purchase', () => this.unlocks.markPaid(verified.transactionRef, verified.amountCents, now, { userId, taxYear: intent.taxYear, tier: intent.tier }))
    if (!(await this.unlocks.isPaid(userId, intent.taxYear, intent.tier))) {
      // Withdrawn already (a refund overtook this call): the row says so, nothing is unlocked.
      throw new UnprocessableError('STORE_PURCHASE_REVOKED', 'Dieser Kauf ist nicht (mehr) gültig.')
    }
    try {
      await verifier.completePurchase(transaction, productId)
    } catch (error) {
      // The unlock stands; the store step is tried again when the app repeats the call.
      this.logger.warn(`Completing the ${platform} purchase failed: ${error instanceof Error ? error.name : 'unknown'}`)
    }
    return { status: 'freigeschaltet' }
  }

  /** A store's server notification: authenticated by the store's own signature; a withdrawn purchase is revoked like a Stripe refund. */
  async processNotification(platform: NativePlatform, rawBody: Buffer | undefined, authorization: string | undefined): Promise<void> {
    const verifier = this.verifiers[platform]
    if (verifier === undefined) throw new UnavailableError('STORE_NOT_CONFIGURED', 'In-app purchase is not configured for this platform in this environment.')
    if (!rawBody) throw new InvalidInputError('STORE_NOTIFICATION_EMPTY', 'The notification has no body.')
    let notification
    try {
      notification = await verifier.readNotification(rawBody, authorization)
    } catch (error) {
      if (error instanceof StoreVerificationError) throw new UnauthenticatedError('STORE_NOTIFICATION_INVALID', 'The notification is not signed by the store.')
      throw error
    }
    if (notification.kind === 'ignored') return
    const ref = notification.transactionRef
    await withSystemDatabaseAccess('payment-webhook', () => this.unlocks.revoke(ref, { kind: 'erstattet' }))
  }
}
