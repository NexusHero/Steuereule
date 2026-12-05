// The expo-iap adapter of the store billing (ADR-0122 rule 7): what the store hands over becomes what the API
// verifies. expo-iap itself only exists in the app, so it is replaced by a fake that records its calls.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ current: 'ios' as 'ios' | 'android' }))
vi.mock('./platform', () => ({ currentNativePlatform: () => platform.current }))

const iap = vi.hoisted(() => {
  const updated: Array<(purchase: unknown) => void> = []
  const failed: Array<(error: { code: string; message: string }) => void> = []
  const removed: string[] = []
  return {
    updated,
    failed,
    removed,
    initConnection: vi.fn(async () => true),
    endConnection: vi.fn(async () => true),
    fetchProducts: vi.fn(async () => [{ id: 'year.unlock', displayPrice: '34,99 €' }] as unknown[] | null),
    finishTransaction: vi.fn(async () => undefined),
    getAvailablePurchases: vi.fn(async () => [] as unknown[]),
    getTransactionJwsIOS: vi.fn(async () => 'a.b.c' as string | null),
    requestPurchase: vi.fn(async () => undefined),
    purchaseUpdatedListener: vi.fn((listener: (purchase: unknown) => void) => {
      updated.push(listener)
      return { remove: () => removed.push('updated') }
    }),
    purchaseErrorListener: vi.fn((listener: (error: { code: string; message: string }) => void) => {
      failed.push(listener)
      return { remove: () => removed.push('failed') }
    }),
  }
})
vi.mock('expo-iap', () => iap)

const JWS = 'eyJhbGciOiJFUzI1NiJ9.eyJ0cmFuc2FjdGlvbiI6MX0.c2ln'

async function load() {
  vi.resetModules()
  return import('./storeBilling.native')
}

beforeEach(() => {
  platform.current = 'ios'
  iap.updated.length = 0
  iap.failed.length = 0
  iap.removed.length = 0
  for (const fn of [iap.initConnection, iap.fetchProducts, iap.finishTransaction, iap.getAvailablePurchases, iap.getTransactionJwsIOS, iap.requestPurchase, iap.endConnection]) fn.mockClear()
  iap.initConnection.mockResolvedValue(true)
  iap.requestPurchase.mockResolvedValue(undefined)
})

describe('storeBilling (native)', () => {
  it('names the platform it runs on', async () => {
    const { storeBilling } = await load()
    expect(storeBilling.platform).toBe('ios')
  })

  it('connects once and reads the localized price of the product, or null when the store does not know it', async () => {
    const { storeBilling } = await load()
    expect(await storeBilling.productPrice('year.unlock')).toBe('34,99 €')
    expect(await storeBilling.productPrice('other')).toBeNull()
    iap.fetchProducts.mockResolvedValueOnce(null)
    expect(await storeBilling.productPrice('year.unlock')).toBeNull()
    expect(iap.initConnection).toHaveBeenCalledTimes(1)
  })

  it('tries the connection again after it failed', async () => {
    iap.initConnection.mockRejectedValueOnce(new Error('store down'))
    const { storeBilling } = await load()
    await expect(storeBilling.productPrice('year.unlock')).rejects.toThrow('store down')
    expect(await storeBilling.productPrice('year.unlock')).toBe('34,99 €')
    expect(iap.initConnection).toHaveBeenCalledTimes(2)
  })

  it('buys tagged with the intent for both stores and hands over the iOS JWS as the transaction', async () => {
    const { storeBilling } = await load()
    const outcome = storeBilling.purchase('year.unlock', 'intent-1')
    await vi.waitFor(() => expect(iap.requestPurchase).toHaveBeenCalled())
    expect(iap.requestPurchase).toHaveBeenCalledWith({
      type: 'in-app',
      request: { apple: { sku: 'year.unlock', appAccountToken: 'intent-1' }, google: { skus: ['year.unlock'], obfuscatedAccountId: 'intent-1' } },
    })
    iap.updated[0]!({ productId: 'other', purchaseToken: JWS })
    iap.updated[0]!({ productId: 'year.unlock', purchaseToken: JWS, appAccountToken: 'intent-1' })
    const result = await outcome
    expect(result).toEqual({ status: 'purchased', purchase: { transaction: JWS, accountToken: 'intent-1', productId: 'year.unlock' } })
    expect(iap.removed.sort()).toEqual(['failed', 'updated'])
    expect(iap.getTransactionJwsIOS).not.toHaveBeenCalled()
  })

  it('asks StoreKit for the JWS when the library hands a bare transaction id on iOS', async () => {
    const { storeBilling } = await load()
    const outcome = storeBilling.purchase('year.unlock', 'intent-1')
    await vi.waitFor(() => expect(iap.updated.length).toBe(1))
    iap.updated[0]!({ productId: 'year.unlock', purchaseToken: '2000000123', appAccountToken: 'intent-1' })
    const result = await outcome
    expect(iap.getTransactionJwsIOS).toHaveBeenCalledWith('year.unlock')
    expect(result).toMatchObject({ status: 'purchased', purchase: { transaction: 'a.b.c' } })
  })

  it('hands over the purchase token and the obfuscated account id on Android', async () => {
    platform.current = 'android'
    const { storeBilling } = await load()
    const outcome = storeBilling.purchase('year.unlock', 'intent-2')
    await vi.waitFor(() => expect(iap.updated.length).toBe(1))
    iap.updated[0]!({ productId: 'year.unlock', purchaseToken: 'play-token', obfuscatedAccountIdAndroid: 'intent-2' })
    expect(await outcome).toEqual({ status: 'purchased', purchase: { transaction: 'play-token', accountToken: 'intent-2', productId: 'year.unlock' } })
    expect(iap.getTransactionJwsIOS).not.toHaveBeenCalled()
  })

  it('keeps an account token the store lost as null', async () => {
    platform.current = 'android'
    iap.getAvailablePurchases.mockResolvedValueOnce([{ productId: 'year.unlock', purchaseToken: null }])
    const { storeBilling } = await load()
    expect(await storeBilling.unfinished()).toEqual([{ transaction: '', accountToken: null, productId: 'year.unlock' }])
  })

  it('is not settled by an unfinished purchase of the same product tagged with another intent or with none', async () => {
    const { storeBilling } = await load()
    const outcome = storeBilling.purchase('year.unlock', 'intent-new')
    await vi.waitFor(() => expect(iap.updated.length).toBe(1))
    let settled = false
    void outcome.then(() => (settled = true))
    iap.updated[0]!({ productId: 'year.unlock', purchaseToken: JWS, appAccountToken: 'intent-old' })
    iap.updated[0]!({ productId: 'year.unlock', purchaseToken: JWS })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(false)
    expect(iap.removed).toEqual([])

    // StoreKit's UUID comes back in upper case.
    iap.updated[0]!({ productId: 'year.unlock', purchaseToken: JWS, appAccountToken: 'INTENT-NEW' })
    expect(await outcome).toMatchObject({ status: 'purchased', purchase: { accountToken: 'INTENT-NEW' } })
  })

  it('reports a cancelled sheet and a deferred payment as outcomes, any other failure as an error', async () => {
    const { storeBilling } = await load()
    const cancelled = storeBilling.purchase('year.unlock', 't')
    await vi.waitFor(() => expect(iap.failed.length).toBe(1))
    iap.failed[0]!({ code: 'user-cancelled', message: 'x' })
    expect(await cancelled).toEqual({ status: 'cancelled' })

    const pending = storeBilling.purchase('year.unlock', 't')
    await vi.waitFor(() => expect(iap.failed.length).toBe(2))
    iap.failed[1]!({ code: 'deferred-payment', message: 'x' })
    expect(await pending).toEqual({ status: 'pending' })

    const broken = storeBilling.purchase('year.unlock', 't')
    await vi.waitFor(() => expect(iap.failed.length).toBe(3))
    iap.failed[2]!({ code: 'network', message: 'no network' })
    await expect(broken).rejects.toThrow('no network')
  })

  it('rejects when the purchase request itself fails, and when the JWS cannot be read', async () => {
    iap.requestPurchase.mockRejectedValueOnce(new Error('refused'))
    const { storeBilling } = await load()
    await expect(storeBilling.purchase('year.unlock', 't')).rejects.toThrow('refused')

    iap.getTransactionJwsIOS.mockRejectedValueOnce(new Error('no jws'))
    const outcome = storeBilling.purchase('year.unlock', 't')
    await vi.waitFor(() => expect(iap.updated.length).toBe(2))
    iap.updated[1]!({ productId: 'year.unlock', purchaseToken: '123', appAccountToken: 't' })
    await expect(outcome).rejects.toThrow('no jws')
  })

  it('finishes the transaction as consumable only for a purchase it handed out', async () => {
    const { storeBilling } = await load()
    const outcome = storeBilling.purchase('year.unlock', 'intent-1')
    await vi.waitFor(() => expect(iap.updated.length).toBe(1))
    const raw = { productId: 'year.unlock', purchaseToken: JWS, appAccountToken: 'intent-1' }
    iap.updated[0]!(raw)
    const result = await outcome
    if (result.status !== 'purchased') throw new Error('expected a purchase')
    await storeBilling.finish(result.purchase)
    expect(iap.finishTransaction).toHaveBeenCalledWith({ purchase: raw, isConsumable: true })
    await storeBilling.finish({ transaction: 'x', accountToken: null, productId: 'p' })
    expect(iap.finishTransaction).toHaveBeenCalledTimes(1)
  })

  it('offers the purchases the store still holds again, each finishable', async () => {
    const held = { productId: 'year.unlock', purchaseToken: JWS, appAccountToken: 'intent-9' }
    iap.getAvailablePurchases.mockResolvedValueOnce([held])
    const { storeBilling } = await load()
    const handles = await storeBilling.unfinished()
    expect(handles).toEqual([{ transaction: JWS, accountToken: 'intent-9', productId: 'year.unlock' }])
    await storeBilling.finish(handles[0]!)
    expect(iap.finishTransaction).toHaveBeenCalledWith({ purchase: held, isConsumable: true })
  })

  it('closes the connection and connects again afterwards', async () => {
    const { storeBilling, closeStoreConnection } = await load()
    await storeBilling.productPrice('year.unlock')
    closeStoreConnection()
    expect(iap.endConnection).toHaveBeenCalled()
    await storeBilling.productPrice('year.unlock')
    expect(iap.initConnection).toHaveBeenCalledTimes(2)
  })
})
