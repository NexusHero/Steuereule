import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { getUnlockControllerStatusQueryKey } from '@steuereule/api-client'
import type { StoreUnlockTier } from '@steuereule/core'
import { isNativeApp } from './platform'
import { storeBilling } from './storeBilling'
import { createStorePurchaseFlow, type StorePurchaseFlow } from './storePurchase'

export type StorePurchaseState = 'idle' | 'purchasing' | 'cancelled' | 'pending' | 'failed-store' | 'failed-server' | 'confirmed'

export interface StorePurchase {
  /** The app sells through the store; false in a browser, where Stripe sells. */
  readonly active: boolean
  /** The store's localized price of the product; null until the store answered. */
  readonly price: string | null
  readonly state: StorePurchaseState
  readonly buy: () => Promise<void>
}

const defaultFlow = createStorePurchaseFlow(storeBilling)

/**
 * The unlock purchase of one tax year in the app (ADR-0122 rule 7). After the API confirmed, the unlock state is
 * read again, the way the return from the Stripe checkout does it; purchases the store still held from an earlier
 * run are delivered first.
 */
export function useStorePurchase(
  taxYear: number,
  tier: StoreUnlockTier,
  { flow = defaultFlow, native = isNativeApp() }: { readonly flow?: StorePurchaseFlow; readonly native?: boolean } = {},
): StorePurchase {
  const queryClient = useQueryClient()
  const [price, setPrice] = useState<string | null>(null)
  const [state, setState] = useState<StorePurchaseState>('idle')
  const running = useRef(false)

  const refreshUnlock = useCallback(
    () => queryClient.invalidateQueries({ queryKey: getUnlockControllerStatusQueryKey(taxYear) }),
    [queryClient, taxYear],
  )

  useEffect(() => {
    if (!native) return
    let active = true
    void flow.price(tier).then((shown) => active && setPrice(shown))
    void flow.recover().then((delivered) => {
      if (active && delivered > 0) void refreshUnlock()
    })
    return () => {
      active = false
    }
  }, [native, flow, tier, refreshUnlock])

  const buy = useCallback(async () => {
    if (running.current) return
    running.current = true
    setState('purchasing')
    try {
      const result = await flow.buy(taxYear, tier)
      if (result.kind === 'confirmed') {
        setState('confirmed')
        await refreshUnlock()
      } else if (result.kind === 'cancelled') setState('cancelled')
      else if (result.kind === 'pending') setState('pending')
      else setState(result.reason === 'store' ? 'failed-store' : 'failed-server')
    } finally {
      running.current = false
    }
  }, [flow, taxYear, tier, refreshUnlock])

  return { active: native, price, state, buy }
}
