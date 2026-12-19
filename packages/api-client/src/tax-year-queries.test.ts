import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import * as client from './index'
import { invalidateTaxYear, isTaxYearQuery } from './tax-year-queries'

const YEAR = 2025

/**
 * Year-independent reads that no write of a tax year changes. Every generated read outside
 * `/v1/steuerjahre/<year>/` has to be named either here or in `TAX_YEAR_INDEPENDENT_PATHS`, so a new
 * endpoint forces the decision whether a tax-year write makes it stale.
 */
const UNAFFECTED_PATHS = [
  '/v1/account/export',
  '/v1/account/second-factor',
  '/v1/account/verification',
  // ADR-0126 §6: minutes in the app, not tax data; the Verlauf reads them on its next fetch.
  '/v1/aktive-zeit',
  '/v1/assistenten',
  '/v1/auth/capabilities',
  '/v1/belegabruf',
  '/v1/capabilities',
  '/v1/device/pending',
  '/v1/device/sessions',
  '/v1/erinnerungen',
  '/v1/eulen-modus/einstellung',
  '/v1/eulen-modus/personendaten-einwilligung',
  '/v1/oauth/client-info',
  '/v1/profile',
  '/v1/web-push-subscriptions/public-key',
]

type KeyGetter = (...args: unknown[]) => readonly unknown[]

/** Every generated query key getter, called with the year first and placeholder ids after it. */
function generatedKeys(): readonly { readonly name: string; readonly key: readonly unknown[] }[] {
  return Object.entries(client)
    .filter(([name, value]) => /^get\w+QueryKey$/.test(name) && typeof value === 'function')
    .map(([name, getter]) => ({ name, key: (getter as KeyGetter)(YEAR, 'id-1', 'id-2') }))
}

const pathOf = (key: readonly unknown[]): string => String(key[0])

describe('isTaxYearQuery', () => {
  it('finds the generated key getters (the list below is not empty by accident)', () => {
    expect(generatedKeys().length).toBeGreaterThan(60)
  })

  it('matches every generated read of the tax year, and none of another year', () => {
    const yearKeys = generatedKeys().filter(({ key }) => pathOf(key).startsWith('/v1/steuerjahre/'))
    expect(yearKeys.length).toBeGreaterThan(50)
    for (const { name, key } of yearKeys) {
      expect(pathOf(key), name).toContain(`/v1/steuerjahre/${YEAR}/`)
      expect(isTaxYearQuery(key, YEAR), name).toBe(true)
      expect(isTaxYearQuery(key, YEAR + 1), name).toBe(false)
    }
  })

  it('matches the year-independent reads built from tax data (history, master data, receipts, employers), and no others', () => {
    const others = generatedKeys().filter(({ key }) => !pathOf(key).startsWith('/v1/steuerjahre/'))
    for (const { name, key } of others) {
      const path = pathOf(key)
      const known = UNAFFECTED_PATHS.includes(path) || isTaxYearQuery(key, YEAR)
      expect(known, `${name} (${path}) is neither tax data nor named as unaffected`).toBe(true)
      expect(isTaxYearQuery(key, YEAR), name).toBe(!UNAFFECTED_PATHS.includes(path))
    }
    for (const path of ['/v1/verlauf', '/v1/stammdaten', '/v1/belege', '/v1/arbeitgeber']) expect(isTaxYearQuery([path], YEAR), path).toBe(true)
  })

  it('also matches keys the app extends, and keeps away from look-alike paths and non-path keys', () => {
    expect(isTaxYearQuery([...client.getReceiptControllerListQueryKey(), 'pages', 'alle', 20], YEAR)).toBe(true)
    expect(isTaxYearQuery([...client.getAdvisorControllerOpeningQueryKey(YEAR), 'conv-1'], YEAR)).toBe(true)
    expect(isTaxYearQuery([`/v1/steuerjahre/${YEAR}0/cockpit`], YEAR)).toBe(false)
    expect(isTaxYearQuery(['/v1/verlaufsdaten'], YEAR)).toBe(false)
    expect(isTaxYearQuery(['owl-voice'], YEAR)).toBe(false)
    expect(isTaxYearQuery([42], YEAR)).toBe(false)
    expect(isTaxYearQuery([], YEAR)).toBe(false)
  })
})

describe('invalidateTaxYear', () => {
  it('marks every read of the year and the history stale, and leaves another year and the profile alone', async () => {
    const queryClient = new QueryClient()
    const keys = {
      cockpit: client.getCockpitControllerGetCockpitSummaryQueryKey(YEAR),
      printoutValues: client.getPrintoutControllerLiveValuesQueryKey(YEAR),
      history: client.getYearHistoryControllerGetQueryKey(),
      masterData: client.getMasterDataControllerReadQueryKey(),
      otherYear: client.getCockpitControllerGetCockpitSummaryQueryKey(YEAR - 1),
      profile: client.getProfileControllerGetProfileQueryKey(),
    }
    for (const key of Object.values(keys)) queryClient.setQueryData(key, { ok: true })
    const spy = vi.spyOn(queryClient, 'invalidateQueries')

    await invalidateTaxYear(queryClient, YEAR)

    expect(spy).toHaveBeenCalledTimes(1)
    const stale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated
    expect(stale(keys.cockpit)).toBe(true)
    expect(stale(keys.printoutValues)).toBe(true)
    expect(stale(keys.history)).toBe(true)
    expect(stale(keys.masterData)).toBe(true)
    expect(stale(keys.otherYear)).toBe(false)
    expect(stale(keys.profile)).toBe(false)
  })
})
