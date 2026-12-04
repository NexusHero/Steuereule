import {
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Purchase,
} from 'expo-iap'
import { currentNativePlatform } from './platform'
import type { PurchaseOutcome, StoreBilling, StorePurchaseHandle } from './storePurchase'

/** The user backing out of the store's sheet is no error. */
const CANCELLED_CODE = 'user-cancelled'
const DEFERRED_CODE = 'deferred-payment'

let connected: Promise<unknown> | null = null
function connect(): Promise<unknown> {
  const open =
    connected ??
    initConnection().catch((error: unknown) => {
      connected = null
      throw error
    })
  connected = open
  return open
}

/** What the API verifies: StoreKit 2's signed transaction (JWS) on iOS, the purchase token on Android. */
function handleOf(purchase: Purchase): StorePurchaseHandle {
  const tagged = purchase as Purchase & { readonly appAccountToken?: string | null; readonly obfuscatedAccountIdAndroid?: string | null }
  return {
    transaction: purchase.purchaseToken ?? '',
    accountToken: tagged.appAccountToken ?? tagged.obfuscatedAccountIdAndroid ?? null,
    productId: purchase.productId,
  }
}

const rawOf = new WeakMap<StorePurchaseHandle, Purchase>()

export const storeBilling: StoreBilling = {
  platform: currentNativePlatform(),

  productPrice: async (productId) => {
    await connect()
    const products = await fetchProducts({ skus: [productId], type: 'in-app' })
    return products?.find((product) => product.id === productId)?.displayPrice ?? null
  },

  purchase: async (productId, accountToken) => {
    await connect()
    return new Promise<PurchaseOutcome>((resolve, reject) => {
      const done = (settle: () => void) => {
        updated.remove()
        failed.remove()
        settle()
      }
      const updated = purchaseUpdatedListener((purchase) => {
        if (purchase.productId !== productId) return
        const handle = handleOf(purchase)
        rawOf.set(handle, purchase)
        done(() => resolve({ status: 'purchased', purchase: handle }))
      })
      const failed = purchaseErrorListener((error) => {
        if (error.code === CANCELLED_CODE) done(() => resolve({ status: 'cancelled' }))
        else if (error.code === DEFERRED_CODE) done(() => resolve({ status: 'pending' }))
        else done(() => reject(new Error(error.message)))
      })
      requestPurchase({
        type: 'in-app',
        request: {
          // The intent travels with the purchase: appAccountToken on iOS, obfuscatedAccountId on Android.
          ios: { sku: productId, appAccountToken: accountToken },
          android: { skus: [productId], obfuscatedAccountIdAndroid: accountToken },
        },
      }).catch((error: unknown) => done(() => reject(error)))
    })
  },

  // A tax-year unlock is consumable: one purchase per year, bought again for the next.
  finish: async (handle) => {
    const raw = rawOf.get(handle)
    if (raw !== undefined) await finishTransaction({ purchase: raw, isConsumable: true })
  },

  unfinished: async () => {
    await connect()
    return (await getAvailablePurchases()).map((purchase) => {
      const handle = handleOf(purchase)
      rawOf.set(handle, purchase)
      return handle
    })
  },
}

export function closeStoreConnection(): void {
  connected = null
  void endConnection()
}
