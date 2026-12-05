import { describe, expect, it } from 'vitest'
import type { GoogleAccessTokens } from '../src/common/google-service-account.js'
import { GoogleStoreVerifier } from '../src/unlock/google-store-verifier.js'
import { StoreUnavailableError, StoreVerificationError } from '../src/unlock/store-verifier.js'
import type { SchedulerTokenVerifier } from '../src/auth/scheduler-token.js'

const PRODUCT = 'de.steuereule.unlock.standard'
const config = { packageName: 'de.steuereule.app', account: { clientEmail: 'play@example.iam', privateKey: 'unused', tokenUri: 'https://oauth.example/token' } }
const tokens = { token: async () => 'access-token' } as unknown as GoogleAccessTokens
const allowAll = { verify: async (authorization: string | undefined) => authorization === 'Bearer pubsub' } as unknown as SchedulerTokenVerifier

function verifierWith(purchase: Record<string, unknown> | number, pushAuth: SchedulerTokenVerifier | null = allowAll) {
  const calls: { url: string; method: string; authorization: string | null }[] = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', authorization: new Headers(init?.headers).get('authorization') })
    if (typeof purchase === 'number') return new Response('{}', { status: purchase })
    return new Response(JSON.stringify(purchase), { status: 200 })
  }) as typeof fetch
  return { verifier: new GoogleStoreVerifier(config, pushAuth, fetchImpl, tokens), calls }
}

describe('GoogleStoreVerifier', () => {
  it('reads the purchase from Google Play with our service account', async () => {
    const { verifier, calls } = verifierWith({ purchaseState: 0, orderId: 'GPA.1', obfuscatedExternalAccountId: 'ABC-DEF', purchaseType: 1 })
    const purchase = await verifier.verifyPurchase('tok/en', PRODUCT)

    expect(purchase).toEqual({ transactionRef: 'google:GPA.1', productId: PRODUCT, accountToken: 'abc-def', state: 'purchased', test: false, amountCents: null })
    expect(calls[0]!.url).toBe(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/de.steuereule.app/purchases/products/${PRODUCT}/tokens/tok%2Fen`)
    expect(calls[0]!.authorization).toBe('Bearer access-token')
  })

  it('marks a license-tester purchase as a test and a canceled one as revoked', async () => {
    await expect(verifierWith({ purchaseState: 0, orderId: 'GPA.2', purchaseType: 0 }).verifier.verifyPurchase('t', PRODUCT)).resolves.toMatchObject({ test: true })
    await expect(verifierWith({ purchaseState: 1, orderId: 'GPA.3' }).verifier.verifyPurchase('t', PRODUCT)).resolves.toMatchObject({ state: 'revoked' })
    await expect(verifierWith({ purchaseState: 2, orderId: 'GPA.4' }).verifier.verifyPurchase('t', PRODUCT)).resolves.toMatchObject({ state: 'revoked' })
  })

  it('reads a purchase with no refundable quantity left as revoked, whatever purchaseState says', async () => {
    await expect(verifierWith({ purchaseState: 0, orderId: 'GPA.5', quantity: 1, refundableQuantity: 0 }).verifier.verifyPurchase('t', PRODUCT)).resolves.toMatchObject({ state: 'revoked' })
    await expect(verifierWith({ purchaseState: 0, orderId: 'GPA.6', quantity: 1, refundableQuantity: 1 }).verifier.verifyPurchase('t', PRODUCT)).resolves.toMatchObject({ state: 'purchased' })
    // Older answers carry no refundableQuantity: purchaseState alone decides.
    await expect(verifierWith({ purchaseState: 0, orderId: 'GPA.7' }).verifier.verifyPurchase('t', PRODUCT)).resolves.toMatchObject({ state: 'purchased' })
  })

  it('refuses a purchase without an order and an unknown token; an outage is unavailable', async () => {
    await expect(verifierWith({ purchaseState: 0 }).verifier.verifyPurchase('t', PRODUCT)).rejects.toBeInstanceOf(StoreVerificationError)
    await expect(verifierWith(404).verifier.verifyPurchase('t', PRODUCT)).rejects.toBeInstanceOf(StoreVerificationError)
    await expect(verifierWith(503).verifier.verifyPurchase('t', PRODUCT)).rejects.toBeInstanceOf(StoreUnavailableError)
  })

  it('consumes the purchase so the product can be bought again, once', async () => {
    const open = verifierWith({ purchaseState: 0, orderId: 'GPA.1', consumptionState: 0 })
    await open.verifier.completePurchase('t', PRODUCT)
    expect(open.calls.map((c) => c.method)).toEqual(['GET', 'POST'])
    expect(open.calls[1]!.url).toMatch(/:consume$/)

    const consumed = verifierWith({ purchaseState: 0, orderId: 'GPA.1', consumptionState: 1 })
    await consumed.verifier.completePurchase('t', PRODUCT)
    expect(consumed.calls.map((c) => c.method)).toEqual(['GET'])
  })

  describe('server notifications', () => {
    const push = (data: object) => Buffer.from(JSON.stringify({ message: { data: Buffer.from(JSON.stringify(data)).toString('base64') } }))
    const voided = { packageName: 'de.steuereule.app', voidedPurchaseNotification: { orderId: 'GPA.9', productType: 1 } }

    it('turns a voided one-time purchase into a revoked transaction', async () => {
      await expect(verifierWith(200).verifier.readNotification(push(voided), 'Bearer pubsub')).resolves.toEqual({ kind: 'revoked', transactionRef: 'google:GPA.9' })
    })

    it('ignores other notices, including a voided subscription', async () => {
      const verifier = verifierWith(200).verifier
      await expect(verifier.readNotification(push({ packageName: 'de.steuereule.app', testNotification: {} }), 'Bearer pubsub')).resolves.toEqual({ kind: 'ignored' })
      await expect(verifier.readNotification(push({ ...voided, voidedPurchaseNotification: { orderId: 'x', productType: 2 } }), 'Bearer pubsub')).resolves.toEqual({ kind: 'ignored' })
    })

    it('refuses a push that is not authenticated, a missing push auth, another app and garbage', async () => {
      await expect(verifierWith(200).verifier.readNotification(push(voided), 'Bearer wrong')).rejects.toBeInstanceOf(StoreVerificationError)
      await expect(verifierWith(200).verifier.readNotification(push(voided), undefined)).rejects.toBeInstanceOf(StoreVerificationError)
      await expect(verifierWith(200, null).verifier.readNotification(push(voided), 'Bearer pubsub')).rejects.toBeInstanceOf(StoreVerificationError)
      await expect(verifierWith(200).verifier.readNotification(push({ ...voided, packageName: 'com.other' }), 'Bearer pubsub')).rejects.toBeInstanceOf(StoreVerificationError)
      await expect(verifierWith(200).verifier.readNotification(Buffer.from('nope'), 'Bearer pubsub')).rejects.toBeInstanceOf(StoreVerificationError)
    })
  })
})
