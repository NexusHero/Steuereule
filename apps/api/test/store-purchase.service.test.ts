import { beforeEach, describe, expect, it } from 'vitest'
import { UnlockService } from '../src/unlock/unlock.service.js'
import { StorePurchaseService } from '../src/unlock/store-purchase.service.js'
import { FakeStoreVerifier, StoreUnavailableError, type StoreVerifiers } from '../src/unlock/store-verifier.js'
import { FakeStoreIntentRepository } from './fakes/fake-store-intent.repository.js'
import { FakeUnlockRepository } from './fakes/fake-unlock.repository.js'

const PRODUCT = 'de.steuereule.unlock.standard'

describe('StorePurchaseService', () => {
  let unlocks: FakeUnlockRepository
  let intents: FakeStoreIntentRepository
  let ios: FakeStoreVerifier
  let android: FakeStoreVerifier
  let service: StorePurchaseService
  let unlock: UnlockService

  const build = (verifiers: StoreVerifiers, testAllowed = false) => {
    unlock = new UnlockService(unlocks, null, 'https://app.example')
    service = new StorePurchaseService(intents, verifiers, unlocks, unlock, testAllowed)
  }

  beforeEach(() => {
    unlocks = new FakeUnlockRepository()
    intents = new FakeStoreIntentRepository()
    ios = new FakeStoreVerifier('ios')
    android = new FakeStoreVerifier('android')
    build({ ios, android })
  })

  const txn = (id: string, token: string, flag?: string, product = PRODUCT) => `fake:${id}:${product}:${token}${flag ? `:${flag}` : ''}`

  it('announces the purchase with the product of the tier and reuses the open intent', async () => {
    const first = await service.startIntent('u1', 2025, 'standard')
    const again = await service.startIntent('u1', 2025, 'standard')

    expect(first.productId).toBe(PRODUCT)
    expect(again.intentId).toBe(first.intentId)
    expect(intents.rows).toHaveLength(1)
  })

  it('refuses the intent when the year needs another tier, is paid already, or no store is configured', async () => {
    await expect(service.startIntent('u1', 2025, 'selbststaendig')).rejects.toMatchObject({ code: 'STORE_TIER_MISMATCH' })

    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    await service.purchase('u1', 'ios', intentId, txn('t1', intentId))
    await expect(service.startIntent('u1', 2025, 'standard')).rejects.toMatchObject({ code: 'ALREADY_PAID' })

    build({})
    await expect(service.startIntent('u1', 2026, 'standard')).rejects.toMatchObject({ code: 'STORE_NOT_CONFIGURED' })
  })

  it('unlocks the year once the store confirms the purchase, with the same state a paid Stripe session sets', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    await expect(service.purchase('u1', 'ios', intentId, txn('t1', intentId))).resolves.toEqual({ status: 'freigeschaltet' })

    await expect(unlock.status('u1', 2025)).resolves.toBe('freigeschaltet')
    expect(unlocks.rows).toEqual([expect.objectContaining({ userId: 'u1', taxYear: 2025, sessionId: 'apple:t1', status: 'bezahlt' })])
  })

  it('is idempotent: the same transaction again is the same answer and no second row', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    await service.purchase('u1', 'ios', intentId, txn('t1', intentId))
    await expect(service.purchase('u1', 'ios', intentId, txn('t1', intentId))).resolves.toEqual({ status: 'freigeschaltet' })

    expect(unlocks.rows).toHaveLength(1)
  })

  it('refuses a transaction that is bound to another intent, and an intent another transaction paid', async () => {
    const a = await service.startIntent('u1', 2025, 'standard')
    await service.purchase('u1', 'ios', a.intentId, txn('t1', a.intentId))

    const b = await service.startIntent('u1', 2026, 'standard')
    await expect(service.purchase('u1', 'ios', b.intentId, txn('t1', b.intentId))).rejects.toMatchObject({ code: 'STORE_TRANSACTION_BOUND' })
    await expect(service.purchase('u1', 'ios', a.intentId, txn('t2', a.intentId))).rejects.toMatchObject({ code: 'STORE_TRANSACTION_BOUND' })
    expect(unlocks.rows).toHaveLength(1)
  })

  it('never unlocks for an intent of someone else or an unknown intent', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    await expect(service.purchase('u2', 'ios', intentId, txn('t1', intentId))).rejects.toMatchObject({ code: 'STORE_INTENT_UNKNOWN' })
    await expect(service.purchase('u1', 'ios', 'nope', txn('t1', 'nope'))).rejects.toMatchObject({ code: 'STORE_INTENT_UNKNOWN' })
    expect(unlocks.rows).toHaveLength(0)
  })

  it('refuses a purchase whose account token or product is not the intent’s', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    await expect(service.purchase('u1', 'ios', intentId, txn('t1', 'someone-elses-token'))).rejects.toMatchObject({ code: 'STORE_PURCHASE_INVALID' })
    await expect(service.purchase('u1', 'ios', intentId, txn('t1', intentId, undefined, 'de.steuereule.unlock.selbststaendig'))).rejects.toMatchObject({ code: 'STORE_PURCHASE_INVALID' })
    await expect(service.purchase('u1', 'ios', intentId, 'garbage')).rejects.toMatchObject({ code: 'STORE_PURCHASE_INVALID' })
    expect(unlocks.rows).toHaveLength(0)
  })

  it('refuses a revoked purchase and a test purchase unless tests are allowed', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    await expect(service.purchase('u1', 'ios', intentId, txn('t1', intentId, 'revoked'))).rejects.toMatchObject({ code: 'STORE_PURCHASE_REVOKED' })
    await expect(service.purchase('u1', 'ios', intentId, txn('t2', intentId, 'test'))).rejects.toMatchObject({ code: 'STORE_TEST_PURCHASE_REFUSED' })
    expect(unlocks.rows).toHaveLength(0)

    build({ ios, android }, true)
    await expect(service.purchase('u1', 'ios', intentId, txn('t2', intentId, 'test'))).resolves.toEqual({ status: 'freigeschaltet' })
  })

  it('answers unavailable when the store cannot be asked, and when the platform has no verifier', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    ios.verifyPurchase = async () => {
      throw new StoreUnavailableError('down')
    }
    await expect(service.purchase('u1', 'ios', intentId, 'x')).rejects.toMatchObject({ code: 'STORE_UNAVAILABLE' })

    build({ ios })
    await expect(service.purchase('u1', 'android', intentId, 'x')).rejects.toMatchObject({ code: 'STORE_NOT_CONFIGURED' })
  })

  it('completes an Android purchase after the unlock, and keeps the unlock when completing fails', async () => {
    const { intentId } = await service.startIntent('u1', 2025, 'standard')
    android.completePurchase = async () => {
      throw new Error('play down')
    }
    await expect(service.purchase('u1', 'android', intentId, txn('o1', intentId))).resolves.toEqual({ status: 'freigeschaltet' })
    await expect(unlock.status('u1', 2025)).resolves.toBe('freigeschaltet')
  })

  describe('store notifications', () => {
    const refund = (id: string) => Buffer.from(JSON.stringify({ revoke: id }))

    it('withdraws the unlock like a refund and stays withdrawn when the purchase is repeated', async () => {
      const { intentId } = await service.startIntent('u1', 2025, 'standard')
      await service.purchase('u1', 'ios', intentId, txn('t1', intentId))

      await service.processNotification('ios', refund('t1'), 'fake-store-signature')

      await expect(unlock.status('u1', 2025)).resolves.not.toBe('freigeschaltet')
      expect(unlocks.rows[0]).toMatchObject({ status: 'erstattet' })
      await expect(service.purchase('u1', 'ios', intentId, txn('t1', intentId))).rejects.toMatchObject({ code: 'STORE_PURCHASE_REVOKED' })
    })

    it('keeps a refund that arrives before the purchase call, and the purchase then unlocks nothing', async () => {
      for (const platform of ['android', 'ios'] as const) {
        const year = platform === 'android' ? 2025 : 2026
        const { intentId } = await service.startIntent('u1', year, 'standard')
        await service.processNotification(platform, refund('early'), 'fake-store-signature')
        await service.processNotification(platform, refund('early'), 'fake-store-signature')
        expect(unlocks.rows.filter((row) => row.taxYear === year)).toHaveLength(0)

        await expect(service.purchase('u1', platform, intentId, txn('early', intentId))).rejects.toMatchObject({ code: 'STORE_PURCHASE_REVOKED' })
        await expect(unlock.status('u1', year)).resolves.not.toBe('freigeschaltet')
        expect(unlocks.rows.find((row) => row.taxYear === year)).toMatchObject({ sessionId: `${platform === 'ios' ? 'apple' : 'google'}:early`, status: 'erstattet' })
        // Repeating the purchase call does not unlock either.
        await expect(service.purchase('u1', platform, intentId, txn('early', intentId))).rejects.toMatchObject({ code: 'STORE_PURCHASE_REVOKED' })
      }
      expect(unlocks.revocations.size).toBe(0)
    })

    it('is idempotent, and a refund of a transaction it never saw creates no unlock', async () => {
      await service.processNotification('ios', refund('unknown'), 'fake-store-signature')
      await service.processNotification('ios', refund('unknown'), 'fake-store-signature')
      expect(unlocks.rows).toHaveLength(0)
      expect([...unlocks.revocations.keys()]).toEqual(['apple:unknown'])
    })

    it('refuses an unsigned notification, an empty body and an unconfigured platform', async () => {
      await expect(service.processNotification('ios', refund('t1'), 'forged')).rejects.toMatchObject({ code: 'STORE_NOTIFICATION_INVALID' })
      await expect(service.processNotification('ios', undefined, 'fake-store-signature')).rejects.toMatchObject({ code: 'STORE_NOTIFICATION_EMPTY' })
      build({})
      await expect(service.processNotification('ios', refund('t1'), 'fake-store-signature')).rejects.toMatchObject({ code: 'STORE_NOT_CONFIGURED' })
    })
  })
})
