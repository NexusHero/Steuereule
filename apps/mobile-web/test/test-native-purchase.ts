// The store purchase as a screen in the app lives it (ADR-0122 rule 7), shared by the screens that sell the unlock.
// The store is a fake the test controls; the API answers through MSW, so the real intent, confirmation and
// "finish only after the API has it" rules run. The caller mocks `platform` and `storeBilling` (vi.mock is per file).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from './test-msw-server'
import type { PurchaseOutcome, StorePurchaseHandle } from '../src/lib/native/storePurchase'

export interface FakeStore {
  readonly purchase: ReturnType<typeof vi.fn<(productId: string, accountToken: string) => Promise<PurchaseOutcome>>>
  readonly finish: ReturnType<typeof vi.fn<(purchase: StorePurchaseHandle) => Promise<void>>>
  readonly productPrice: ReturnType<typeof vi.fn<(productId: string) => Promise<string | null>>>
  readonly unfinished: ReturnType<typeof vi.fn<() => Promise<readonly StorePurchaseHandle[]>>>
}

const INTENT = { intentId: 'a1b2c3d4-0000-4000-8000-000000000001', productId: 'unlock.test' }
const HANDLE: StorePurchaseHandle = { transaction: 'header.payload.signature', accountToken: INTENT.intentId, productId: INTENT.productId }

export function nativePurchaseCases(options: { readonly store: FakeStore; readonly render: () => void; readonly button: string; readonly tier: 'standard' | 'selbststaendig' }) {
  const { store, render, button, tier } = options
  const confirmations: unknown[] = []
  const intents: unknown[] = []
  let confirmStatus = 200

  beforeEach(() => {
    confirmations.length = 0
    intents.length = 0
    confirmStatus = 200
    store.purchase.mockReset()
    store.finish.mockReset().mockResolvedValue(undefined)
    store.productPrice.mockReset().mockResolvedValue('34,99 €')
    store.unfinished.mockReset().mockResolvedValue([])
    server.use(
      http.post('*/v1/unlock/store-intent', async ({ request }) => {
        intents.push(await request.json())
        return HttpResponse.json(INTENT, { status: 201 })
      }),
      http.post('*/v1/unlock/store-purchase', async ({ request }) => {
        confirmations.push(await request.json())
        return confirmStatus === 200 ? new HttpResponse(null, { status: 204 }) : HttpResponse.json({ message: 'down' }, { status: confirmStatus })
      }),
    )
  })

  describe('the store purchase in the app', () => {
    it('shows the store price and the store button instead of the Stripe checkout', async () => {
      render()
      expect(await screen.findByText('Im Store freischalten')).toBeTruthy()
      await waitFor(() => expect(screen.getAllByText(/34,99 €/).length).toBeGreaterThan(0))
    })

    it('asks for an intent of the tier, buys the intent product tagged with it, confirms, then finishes', async () => {
      store.purchase.mockResolvedValue({ status: 'purchased', purchase: HANDLE })
      render()
      fireEvent.click(await screen.findByTestId(button))
      expect(await screen.findByText(/Danke, das Jahr 2025 ist freigeschaltet/)).toBeTruthy()
      expect(intents).toEqual([{ taxYear: 2025, tier }])
      expect(store.purchase).toHaveBeenCalledWith(INTENT.productId, INTENT.intentId)
      expect(confirmations).toEqual([{ platform: 'ios', intentId: INTENT.intentId, transaction: HANDLE.transaction }])
      expect(store.finish).toHaveBeenCalledWith(HANDLE)
      expect(store.finish.mock.invocationCallOrder[0]!).toBeGreaterThan(store.purchase.mock.invocationCallOrder[0]!)
    })

    it('says pending while the store holds the purchase, and confirms nothing yet', async () => {
      store.purchase.mockResolvedValue({ status: 'pending' })
      render()
      fireEvent.click(await screen.findByTestId(button))
      expect(await screen.findByText(/wartet noch auf Freigabe durch den Store/)).toBeTruthy()
      expect(confirmations).toEqual([])
      expect(store.finish).not.toHaveBeenCalled()
    })

    it('says cancelled, charges nothing and confirms nothing', async () => {
      store.purchase.mockResolvedValue({ status: 'cancelled' })
      render()
      fireEvent.click(await screen.findByTestId(button))
      expect(await screen.findByText(/Der Kauf wurde abgebrochen/)).toBeTruthy()
      expect(confirmations).toEqual([])
      expect(store.finish).not.toHaveBeenCalled()
    })

    it('says so when the store breaks', async () => {
      store.purchase.mockRejectedValue(new Error('store down'))
      render()
      fireEvent.click(await screen.findByTestId(button))
      expect(await screen.findByText(/Der Store hat den Kauf nicht abgeschlossen/)).toBeTruthy()
      expect(confirmations).toEqual([])
    })

    it('keeps the purchase with the store when the server does not confirm, and delivers it again next time', async () => {
      store.purchase.mockResolvedValue({ status: 'purchased', purchase: HANDLE })
      confirmStatus = 503
      render()
      fireEvent.click(await screen.findByTestId(button))
      expect(await screen.findByText(/wir konnten ihn noch nicht bestätigen/)).toBeTruthy()
      expect(store.finish).not.toHaveBeenCalled()
    })

    it('delivers a purchase the store still holds when the screen opens (redelivery), then finishes it', async () => {
      store.unfinished.mockResolvedValue([HANDLE])
      render()
      await waitFor(() => expect(store.finish).toHaveBeenCalledWith(HANDLE))
      expect(confirmations).toEqual([{ platform: 'ios', intentId: INTENT.intentId, transaction: HANDLE.transaction }])
    })

    it('leaves a redelivered purchase with the store when the server still refuses', async () => {
      store.unfinished.mockResolvedValue([HANDLE])
      confirmStatus = 503
      render()
      await waitFor(() => expect(confirmations).toHaveLength(1))
      expect(store.finish).not.toHaveBeenCalled()
    })
  })
}
