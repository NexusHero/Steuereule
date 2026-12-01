import type { QueryClient, QueryKey } from '@tanstack/react-query'

/**
 * Reads outside `/v1/steuerjahre/<year>/` that are built from the tax data of the years: the history
 * across years, the master data, the receipts (their filled fields and assignment) and the employers
 * known from earlier wage statements. A write to a tax year can change each of them.
 */
const TAX_DATA_PATHS = ['/v1/verlauf', '/v1/stammdaten', '/v1/belege', '/v1/arbeitgeber'] as const

const isPathOrBelow = (path: string, base: string): boolean => path === base || path.startsWith(`${base}/`)

/**
 * Whether a query reads data of the tax year `year`. The generated query keys start with the request
 * path, so every read under `/v1/steuerjahre/<year>/` counts, a new endpoint included, plus the
 * year-independent reads that are built from tax data.
 */
export function isTaxYearQuery(queryKey: QueryKey, year: number): boolean {
  const path = queryKey[0]
  if (typeof path !== 'string') return false
  return isPathOrBelow(path, `/v1/steuerjahre/${year}`) || TAX_DATA_PATHS.some((base) => isPathOrBelow(path, base))
}

/**
 * After a write that changes the tax data of `year` (an owl draft applied or undone, a receipt read,
 * moved or deleted, a confirmation): marks every read of that year stale, and the reads built from it.
 * Active queries refetch at once, the others on their next use.
 */
export async function invalidateTaxYear(queryClient: QueryClient, year: number): Promise<void> {
  await queryClient.invalidateQueries({ predicate: (query) => isTaxYearQuery(query.queryKey, year) })
}
