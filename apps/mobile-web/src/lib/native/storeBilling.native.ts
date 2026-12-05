import {
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  getTransactionJwsIOS,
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

/** A StoreKit 2 signed transaction is a JWS: three base64url segments. */
const JWS_SHAPE = /^[\w-]+\.[\w-]+\.[\w-]*$/

/**
 * What the API verifies: StoreKit 2's signed transaction (JWS) on iOS, the purchase token on Android. expo-iap 6.6
 * documents `purchaseToken` as "iOS JWS, Android purchaseToken"; on iOS the shape is checked and, should the library
 * hand something else, the JWS is asked from StoreKit by product, so the API never gets a bare transaction id.
 */
async function handleOf(purchase: Purchase): Promise<StorePurchaseHandle> {
  let transaction = purchase.purchaseToken ?? ''
  if (currentNativePlatform() === 'ios' && !JWS_SHAPE.test(transaction)) transaction = (await getTransactionJwsIOS(purchase.productId)) ?? ''
  return { transaction, accountToken: accountTokenOf(purchase), productId: purchase.productId }
}

/** The intent a purchase was tagged with: appAccountToken on iOS, obfuscatedAccountId on Android. */
function accountTokenOf(purchase: Purchase): string | null {
  return ('appAccountToken' in purchase ? purchase.appAccountToken : undefined) ?? ('obfuscatedAccountIdAndroid' in purchase ? purchase.obfuscatedAccountIdAndroid : undefined) ?? null
}

/**
 * Whether a purchase the store reports is the one this request started. The product alone does not say it: an
 * unfinished purchase of the same product (an earlier tax year, a sale the app never confirmed) arrives through the
 * same listener. StoreKit hands the token back as an upper-case UUID, so the comparison ignores case.
 */
function isPurchaseOf(purchase: Purchase, productId: string, accountToken: string): boolean {
  return purchase.productId === productId && accountTokenOf(purchase)?.toLowerCase() === accountToken.toLowerCase()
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
        // Any other purchase stays with the store; `unfinished` delivers it under its own intent.
        if (!isPurchaseOf(purchase, productId, accountToken)) return
        handleOf(purchase).then(
          (handle) => {
            rawOf.set(handle, purchase)
            done(() => resolve({ status: 'purchased', purchase: handle }))
          },
          (error: unknown) => done(() => reject(error)),
        )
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
          apple: { sku: productId, appAccountToken: accountToken },
          google: { skus: [productId], obfuscatedAccountId: accountToken },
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
    return Promise.all(
      (await getAvailablePurchases()).map(async (purchase) => {
        const handle = await handleOf(purchase)
        rawOf.set(handle, purchase)
        return handle
      }),
    )
  },
}

export function closeStoreConnection(): void {
  connected = null
  void endConnection()
}
