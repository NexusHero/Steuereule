import Stripe from 'stripe'
import { PaymentProviderUnavailableError, PriceNotConfiguredError, type CheckoutLookup, type CheckoutRequest, type CheckoutSession, type PaymentEvent, type PaymentProvider, type Price, type SessionOwner } from './payment-provider.js'
import type { UnlockTier } from './unlock.repository.js'

export interface StripeConfig {
  secretKey: string
  webhookSecret: string
  priceId: string
  /** STRIPE_PRICE_ID_SELBSTSTAENDIG: the higher price for a year with self-employment (ADR-0101 §21); optional. */
  priceIdSelfEmployed?: string
}

export function resolveStripeConfig(env: NodeJS.ProcessEnv = process.env): StripeConfig | undefined {
  const secretKey = env.STRIPE_SECRET_KEY?.trim()
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim()
  const priceId = env.STRIPE_PRICE_ID?.trim()
  const set = [secretKey, webhookSecret, priceId].filter(Boolean).length
  if (set === 0) return undefined
  if (!secretKey || !webhookSecret || !priceId) {
    throw new Error('STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID must be set together.')
  }
  const priceIdSelfEmployed = env.STRIPE_PRICE_ID_SELBSTSTAENDIG?.trim()
  return { secretKey, webhookSecret, priceId, ...(priceIdSelfEmployed ? { priceIdSelfEmployed } : {}) }
}

/**
 * The consent to start before the withdrawal period ends (§ 356 Abs. 5 BGB), naming what the tier
 * actually provides (H2-39): the printout, or for the self-employed the fill-in help and exports too.
 */
export const REVOCATION_NOTICE: Readonly<Record<UnlockTier, string>> = {
  standard:
    'Ich stimme ausdrücklich zu, dass SteuerEule vor Ablauf der Widerrufsfrist mit der ' +
    'Bereitstellung des Formular-Ausdrucks für dieses Steuerjahr beginnt, und weiß, dass ich dadurch mein ' +
    'Widerrufsrecht verliere.',
  selbststaendig:
    'Ich stimme ausdrücklich zu, dass SteuerEule vor Ablauf der Widerrufsfrist mit der ' +
    'Bereitstellung der Freischaltung für Selbstständige für dieses Steuerjahr (Ausfüllhilfe für Mein ELSTER, ' +
    'Exporte und Formular-Ausdruck) beginnt, und weiß, dass ich dadurch mein Widerrufsrecht verliere.',
}

/** How long a price read from Stripe is reused before it is read again. */
const PRICE_CACHE_MS = 10 * 60_000

/**
 * Bounds for a call to the Stripe API. Checkout, the session lookup and the price run while the user's request
 * waits, the payment lookup while Stripe waits on the webhook. The SDK's defaults are 80 s per attempt and two
 * retries, so a hung API would hold a request for minutes. Stripe answers these calls in well under 2 s; 8 s per
 * attempt leaves room for a slow one, and one retry (the SDK sends an idempotency key, so a retried create is not
 * doubled) bounds a call at about 17 s with the SDK's back-off.
 */
export const STRIPE_CONNECTION = { timeout: 8_000, maxNetworkRetries: 1 } as const

/** The connection settings a client takes: the bounds, and in a test the address of a local stand-in. */
export type StripeConnection = Pick<Stripe.StripeConfig, 'timeout' | 'maxNetworkRetries' | 'host' | 'port' | 'protocol'>

/** The one place the Stripe client is built, with its bounds. */
export function createStripeClient(secretKey: string, connection: StripeConnection = STRIPE_CONNECTION): Stripe {
  return new Stripe(secretKey, connection)
}

/** The parts of the Stripe SDK the adapter uses; a test passes a stub, production the real client. */
export type StripeClient = Pick<Stripe, 'checkout' | 'prices' | 'webhooks'>

/** Stripe Checkout adapter. */
export class StripePaymentProvider implements PaymentProvider {
  private readonly stripe: StripeClient
  private readonly prices = new Map<string, { price: Price; at: number }>()

  constructor(
    private readonly config: StripeConfig,
    client?: StripeClient,
    private readonly clock: () => number = Date.now,
  ) {
    this.stripe = client ?? createStripeClient(config.secretKey)
  }

  private priceIdOf(tier: UnlockTier): string | undefined {
    return tier === 'selbststaendig' ? this.config.priceIdSelfEmployed : this.config.priceId
  }

  async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
    const tier = request.tier ?? 'standard'
    const price = this.priceIdOf(tier)
    if (!price) throw new PriceNotConfiguredError(tier)
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        line_items: [{ price, quantity: 1 }],
        client_reference_id: request.userId,
        metadata: { userId: request.userId, steuerjahr: String(request.taxYear), stufe: tier },
        success_url: request.successUrl,
        cancel_url: request.cancelUrl,
        locale: 'de',
        consent_collection: { terms_of_service: 'required' },
        custom_text: { terms_of_service_acceptance: { message: REVOCATION_NOTICE[tier] } },
        invoice_creation: { enabled: true },
      },
      request.idempotencyKey ? { idempotencyKey: request.idempotencyKey } : undefined,
    )
    if (!session.url) throw new Error('Stripe returned a Checkout Session without a URL')
    return { id: session.id, url: session.url }
  }

  async lookupCheckout(sessionId: string): Promise<CheckoutLookup> {
    let session: Stripe.Checkout.Session
    try {
      session = await this.stripe.checkout.sessions.retrieve(sessionId)
    } catch (error) {
      // A session Stripe does not know (another account, a fake one from a test run) can never be paid.
      if (error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing') return { state: 'closed' }
      throw error
    }
    if (session.status === 'open' && session.url) return { state: 'open', url: session.url }
    if (session.status === 'complete') {
      return session.payment_status === 'unpaid' ? { state: 'pending' } : { state: 'paid', amountCents: session.amount_total ?? null }
    }
    return { state: 'closed' }
  }

  async priceOf(tier: UnlockTier): Promise<Price | null> {
    const id = this.priceIdOf(tier)
    if (!id) return null
    const cached = this.prices.get(id)
    if (cached && this.clock() - cached.at < PRICE_CACHE_MS) return cached.price
    try {
      const price = await this.stripe.prices.retrieve(id)
      if (price.unit_amount === null || !Number.isSafeInteger(price.unit_amount) || price.unit_amount < 0) return null
      const read = { amountCents: price.unit_amount, currency: price.currency }
      this.prices.set(id, { price: read, at: this.clock() })
      return read
    } catch {
      return null
    }
  }

  async verifyEvent(rawData: Buffer, signature: string): Promise<PaymentEvent> {
    // The cases below are STRIPE_WEBHOOK_EVENTS; the deployment docs subscribe the endpoint to exactly these.
    const event = this.stripe.webhooks.constructEvent(rawData, signature, this.config.webhookSecret)
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object
        if (session.payment_status !== 'paid') return { kind: 'ignoriert' }
        const owner = ownerOf(session.metadata)
        return { kind: 'bezahlt', sessionId: session.id, amountCents: session.amount_total ?? null, ...(owner ? { owner } : {}) }
      }
      case 'checkout.session.async_payment_failed':
        // Without this a bounced direct debit leaves the row open, and every new attempt answers "pending".
        return { kind: 'geschlossen', sessionId: event.data.object.id }
      case 'charge.refunded': {
        // Only a full refund takes the unlock back; a partial one is a goodwill gesture.
        const charge = event.data.object
        if (!charge.refunded) return { kind: 'ignoriert' }
        const session = await this.sessionOfPaymentIntent(charge.payment_intent)
        return session ? { kind: 'zurueckgenommen', reason: { kind: 'erstattet' }, ...session } : { kind: 'ignoriert' }
      }
      case 'charge.dispute.created': {
        const session = await this.sessionOfPaymentIntent(event.data.object.payment_intent)
        return session ? { kind: 'zurueckgenommen', reason: { kind: 'angefochten', disputeId: event.data.object.id }, ...session } : { kind: 'ignoriert' }
      }
      case 'charge.dispute.closed': {
        if (event.data.object.status !== 'won') return { kind: 'ignoriert' }
        const session = await this.sessionOfPaymentIntent(event.data.object.payment_intent)
        return session ? { kind: 'wiederhergestellt', disputeId: event.data.object.id, ...session } : { kind: 'ignoriert' }
      }
      default:
        return { kind: 'ignoriert' }
    }
  }

  /**
   * Refunds and disputes name the payment, not the checkout session; Stripe says which session it was, and
   * whose (its metadata), so the event can be recorded even when it overtakes the session's own event.
   */
  private async sessionOfPaymentIntent(paymentIntent: string | Stripe.PaymentIntent | null): Promise<{ sessionId: string; owner?: SessionOwner } | null> {
    const id = typeof paymentIntent === 'string' ? paymentIntent : (paymentIntent?.id ?? null)
    if (id === null) return null
    try {
      const sessions = await this.stripe.checkout.sessions.list({ payment_intent: id, limit: 1 })
      const session = sessions.data[0]
      if (!session) return null
      const owner = ownerOf(session.metadata)
      return { sessionId: session.id, ...(owner ? { owner } : {}) }
    } catch (error) {
      throw new PaymentProviderUnavailableError('Stripe could not say which checkout session the payment belongs to.', { cause: error })
    }
  }
}

/** The events the webhook endpoint must be subscribed to (`test/config/deployment-wiring.test.ts` keeps the docs equal). */
export const STRIPE_WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.closed',
] as const

function ownerOf(metadata: Stripe.Metadata | null): SessionOwner | undefined {
  const userId = metadata?.userId
  const taxYear = Number(metadata?.steuerjahr)
  const tier = metadata?.stufe === 'selbststaendig' ? 'selbststaendig' : metadata?.stufe === 'standard' ? 'standard' : undefined
  if (!userId || !Number.isInteger(taxYear) || tier === undefined) return undefined
  return { userId, taxYear, tier }
}
