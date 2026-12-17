import type { QueryClient } from '@tanstack/react-query'
import type { TaxEstimateDto } from '@steuereule/api-client'

/** The middle of the estimated refund (negative: a back payment); null when there is no estimate. */
export function estimateMidpoint(estimate: TaxEstimateDto | null | undefined): number | null {
  if (estimate?.kind !== 'spanne' || estimate.result == null) return null
  return Math.round((estimate.result.from + estimate.result.to) / 2)
}

const effectKey = (year: number, slug: string) => ['interview-effect', year, slug] as const

/** Session-local like the interview. Clearing the account cache also discards pending
 * measurements. A late save must not recreate one after logout or supersede a newer edit. */
export function beginEffect(client: QueryClient, year: number, slug: string) {
  const key = effectKey(year, slug)
  const pending = Symbol()
  client.setQueryData(key, pending)
  return (before: number | null, after: number | null) => {
    if (client.getQueryData(key) !== pending) return
    client.setQueryData(key, before === null || after === null ? null : after - before)
  }
}

export function effectOf(client: QueryClient, year: number, slug: string): number | null {
  const value = client.getQueryData(effectKey(year, slug))
  return typeof value === 'number' ? value : null
}
