import type { StoreBilling } from './storePurchase'

/** No store in a browser: the web sells the unlock through Stripe. The app's billing is `storeBilling.native.ts`. */
export const storeBilling: StoreBilling = {
  platform: null,
  productPrice: async () => null,
  purchase: async () => ({ status: 'cancelled' }),
  finish: async () => undefined,
  unfinished: async () => [],
}
