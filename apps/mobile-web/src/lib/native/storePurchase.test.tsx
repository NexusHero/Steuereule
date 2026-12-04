import { describe, expect, it, vi } from 'vitest'
import { STORE_PRODUCT_IDS } from '@steuereule/core'
import { createStorePurchaseFlow, type PurchaseOutcome, type StoreBilling, type StorePurchaseApi, type StorePurchaseHandle } from './storePurchase'

const handle: StorePurchaseHandle = { transaction: 'signed-jws', accountToken: 'intent-1', productId: STORE_PRODUCT_IDS.standard }

function setup(over: { outcome?: PurchaseOutcome; platform?: 'ios' | 'android' | null; unfinished?: StorePurchaseHandle[] } = {}) {
  const calls: string[] = []
  const billing: StoreBilling = {
    platform: over.platform === undefined ? 'ios' : over.platform,
    productPrice: vi.fn(async () => '34,99 €'),
    purchase: vi.fn(async () => over.outcome ?? ({ status: 'purchased', purchase: handle } as const)),
    finish: vi.fn(async () => void calls.push('finish')),
    unfinished: vi.fn(async () => over.unfinished ?? []),
  }
  const api: StorePurchaseApi = {
    requestIntent: vi.fn(async () => ({ intentId: 'intent-1', productId: STORE_PRODUCT_IDS.standard })),
    confirm: vi.fn(async () => void calls.push('confirm')),
  }
  return { billing, api, calls, flow: createStorePurchaseFlow(billing, api) }
}

describe('the store purchase flow', () => {
  it('asks for an intent, buys that product tagged with it, confirms with the API, then finishes', async () => {
    const { flow, billing, api, calls } = setup()
    expect(await flow.buy(2025, 'standard')).toEqual({ kind: 'confirmed' })
    expect(api.requestIntent).toHaveBeenCalledWith(2025, 'standard')
    expect(billing.purchase).toHaveBeenCalledWith(STORE_PRODUCT_IDS.standard, 'intent-1')
    expect(api.confirm).toHaveBeenCalledWith({ platform: 'ios', intentId: 'intent-1', transaction: 'signed-jws' })
    expect(calls).toEqual(['confirm', 'finish']) // finished only after the server confirmed
  })

  it('sends the Android purchase token with the android platform', async () => {
    const { flow, api } = setup({ platform: 'android', outcome: { status: 'purchased', purchase: { ...handle, transaction: 'play-token' } } })
    await flow.buy(2025, 'standard')
    expect(api.confirm).toHaveBeenCalledWith({ platform: 'android', intentId: 'intent-1', transaction: 'play-token' })
  })

  it('does not finish the transaction when the API did not confirm, and says the server failed', async () => {
    const { flow, api, calls } = setup()
    vi.mocked(api.confirm).mockRejectedValueOnce(new Error('503'))
    const result = await flow.buy(2025, 'standard')
    expect(result).toMatchObject({ kind: 'failed', reason: 'server' })
    expect(calls).not.toContain('finish')
  })

  it('reports a cancelled purchase without touching the API afterwards', async () => {
    const { flow, api } = setup({ outcome: { status: 'cancelled' } })
    expect(await flow.buy(2025, 'standard')).toEqual({ kind: 'cancelled' })
    expect(api.confirm).not.toHaveBeenCalled()
  })

  it('reports a purchase held for approval as pending', async () => {
    const { flow, api } = setup({ outcome: { status: 'pending' } })
    expect(await flow.buy(2025, 'standard')).toEqual({ kind: 'pending' })
    expect(api.confirm).not.toHaveBeenCalled()
  })

  it('fails as "store" when the store breaks, and as "server" when no intent could be made', async () => {
    const a = setup()
    vi.mocked(a.billing.purchase).mockRejectedValueOnce(new Error('billing unavailable'))
    expect(await a.flow.buy(2025, 'standard')).toMatchObject({ kind: 'failed', reason: 'store' })

    const b = setup()
    vi.mocked(b.api.requestIntent).mockRejectedValueOnce(new Error('409'))
    expect(await b.flow.buy(2025, 'standard')).toMatchObject({ kind: 'failed', reason: 'server' })
    expect(b.billing.purchase).not.toHaveBeenCalled()
  })

  it('has no store in a browser', async () => {
    const { flow } = setup({ platform: null })
    expect(await flow.buy(2025, 'standard')).toMatchObject({ kind: 'failed', reason: 'unavailable' })
  })

  it('reads the price of the tier from the store product', async () => {
    const { flow, billing } = setup()
    expect(await flow.price('selbststaendig')).toBe('34,99 €')
    expect(billing.productPrice).toHaveBeenCalledWith(STORE_PRODUCT_IDS.selbststaendig)
  })

  it('knows no price when the store does not answer', async () => {
    const { flow, billing } = setup()
    vi.mocked(billing.productPrice).mockRejectedValueOnce(new Error('offline'))
    expect(await flow.price('standard')).toBeNull()
  })

  it('delivers purchases the store still holds, with the intent they were tagged with', async () => {
    const { flow, api, calls } = setup({ unfinished: [handle, { ...handle, accountToken: null }] })
    expect(await flow.recover()).toBe(1)
    expect(api.confirm).toHaveBeenCalledTimes(1)
    expect(calls).toEqual(['confirm', 'finish'])
  })

  it('leaves an undeliverable purchase with the store', async () => {
    const { flow, api, calls } = setup({ unfinished: [handle] })
    vi.mocked(api.confirm).mockRejectedValueOnce(new Error('offline'))
    expect(await flow.recover()).toBe(0)
    expect(calls).not.toContain('finish')
  })
})
