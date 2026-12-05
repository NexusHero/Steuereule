import { STORE_PRODUCT_IDS, type NativePlatform, type StoreUnlockTier } from '@steuereule/core'
import { unlockControllerStoreIntent, unlockControllerStorePurchase } from '@steuereule/api-client'

const JSON_HEADERS = { 'content-type': 'application/json' }

/**
 * Buying the unlock in the store (ADR-0122 rule 7, #667): StoreKit 2 on iOS, Play Billing on Android. The app
 * never decides what was bought. It asks the API for a purchase intent (which names the product and the tax year),
 * buys that product tagged with the intent, and hands the store's proof to the API, which verifies it with Apple or
 * Google. Only after the API confirmed does the app finish the transaction with the store, so a purchase that
 * the server has not seen is offered again instead of being lost.
 */
export interface StoreIntent {
  readonly intentId: string
  readonly productId: string
}

export interface StorePurchaseHandle {
  /** What the API verifies: the signed transaction (JWS) on iOS, the purchase token on Android. */
  readonly transaction: string
  /** The intent the purchase was tagged with (appAccountToken / obfuscatedAccountId); null when the store lost it. */
  readonly accountToken: string | null
  readonly productId: string
}

export type PurchaseOutcome =
  | { readonly status: 'purchased'; readonly purchase: StorePurchaseHandle }
  | { readonly status: 'cancelled' }
  /** The store holds the purchase for approval (Ask to Buy, a slow payment method): it arrives later. */
  | { readonly status: 'pending' }

export interface StoreBilling {
  readonly platform: NativePlatform | null
  /** The localized price the store shows for the product ("34,99 €"); null when the store does not know it. */
  readonly productPrice: (productId: string) => Promise<string | null>
  readonly purchase: (productId: string, accountToken: string) => Promise<PurchaseOutcome>
  /** Tells the store the purchase is delivered: it will not be offered again. */
  readonly finish: (purchase: StorePurchaseHandle) => Promise<void>
  /** Purchases the store still holds as unfinished. */
  readonly unfinished: () => Promise<readonly StorePurchaseHandle[]>
}

export interface StorePurchaseApi {
  readonly requestIntent: (taxYear: number, tier: StoreUnlockTier) => Promise<StoreIntent>
  readonly confirm: (body: { readonly platform: NativePlatform; readonly intentId: string; readonly transaction: string }) => Promise<void>
}

export const storePurchaseApi: StorePurchaseApi = {
  requestIntent: async (taxYear, tier) => {
    const { data } = await unlockControllerStoreIntent({ headers: JSON_HEADERS, body: JSON.stringify({ taxYear, tier }) })
    return data
  },
  confirm: async (body) => {
    await unlockControllerStorePurchase({ headers: JSON_HEADERS, body: JSON.stringify(body) })
  },
}

export type StorePurchaseResult =
  | { readonly kind: 'confirmed' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'pending' }
  /** `store`: the store refused or broke; `server`: the API did not confirm (the purchase stays with the store); `unavailable`: no store here. */
  | { readonly kind: 'failed'; readonly reason: 'store' | 'server' | 'unavailable'; readonly error?: unknown }

export interface StorePurchaseFlow {
  readonly price: (tier: StoreUnlockTier) => Promise<string | null>
  readonly buy: (taxYear: number, tier: StoreUnlockTier) => Promise<StorePurchaseResult>
  /** Delivers purchases the store still holds (the app closed, or the answer got lost, between paying and confirming). */
  readonly recover: () => Promise<number>
}

export function createStorePurchaseFlow(billing: StoreBilling, api: StorePurchaseApi = storePurchaseApi): StorePurchaseFlow {
  async function deliver(platform: NativePlatform, intentId: string, purchase: StorePurchaseHandle): Promise<void> {
    await api.confirm({ platform, intentId, transaction: purchase.transaction })
    // Finished only now: until the API has it, the store keeps the purchase and offers it again.
    await billing.finish(purchase)
  }

  return {
    price: async (tier) => {
      try {
        return await billing.productPrice(STORE_PRODUCT_IDS[tier])
      } catch {
        return null
      }
    },

    async buy(taxYear, tier) {
      const { platform } = billing
      if (platform === null) return { kind: 'failed', reason: 'unavailable' }

      let intent: StoreIntent
      try {
        intent = await api.requestIntent(taxYear, tier)
      } catch (error) {
        return { kind: 'failed', reason: 'server', error }
      }

      let outcome: PurchaseOutcome
      try {
        outcome = await billing.purchase(intent.productId, intent.intentId)
      } catch (error) {
        return { kind: 'failed', reason: 'store', error }
      }
      if (outcome.status === 'cancelled') return { kind: 'cancelled' }
      if (outcome.status === 'pending') return { kind: 'pending' }

      try {
        await deliver(platform, intent.intentId, outcome.purchase)
        return { kind: 'confirmed' }
      } catch (error) {
        return { kind: 'failed', reason: 'server', error }
      }
    },

    async recover() {
      const { platform } = billing
      if (platform === null) return 0
      let delivered = 0
      for (const purchase of await billing.unfinished().catch(() => [])) {
        if (purchase.accountToken === null) continue
        try {
          await deliver(platform, purchase.accountToken, purchase)
          delivered++
        } catch {
          // Still not confirmed: it stays with the store and is tried again next time.
        }
      }
      return delivered
    },
  }
}
