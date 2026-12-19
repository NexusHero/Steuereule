import type { PaymentReturn } from '@steuereule/core'
// Shared by the tests of the self-employed area: the render frame and honest default answers (contract-typed).
import type { RenderResult } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { BookDto, BusinessProfileDto, ElsterFormEntryDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { BusinessScreen } from './BusinessScreen'
import { renderWithQuery } from '../../../test/test-render'
import { createAppAuthClient } from '../../auth/auth-client'
import { AuthClientProvider } from '../../auth/AuthClientProvider'

export const YEAR = 2025
export const BASE_URL = `*/v1/steuerjahre/${YEAR}/selbststaendig`

export const BASE_PROFILE: BusinessProfileDto = {
  person: 'A',
  business: 1,
  vatPeriodFacts: {},
  disposalFacts: null,
  retainedFacts: null,
  confirmedKind: null,
  professionAnswers: null,
  suggestion: null,
  name: null,
  mode: 'euer',
  chart: 'SKR03',
  smallBusiness: false,
  vatMethod: 'ist',
  municipalityAgs: null,
  multiplierOverride: null,
  startDate: null,
  vatPrepaymentsCents: null,
  tradeTaxInputs: {},
  lossFacts: {},
  partnershipShares: [],
  bookExists: false,
}

export const EMPTY_BOOK: BookDto = { chart: 'SKR03', mode: 'euer', lockedThrough: null, integrity: { ok: true }, entries: [] }

export const SMALL_OK = { eligible: true, priorYearLimitEur: 25_000, currentYearLimitEur: 100_000, crossed: null, foundingYear: false, priorYearKnown: true, turnoverEur: 0, matchesProfile: true }
export const VAT = (balanceEur: number) => ({
  figures: {},
  result: { outputVat: { standard: 0, reduced: 0, zero: 0 }, inputVatDeductibleEur: 0, inputVatCorrectionEur: 0, vatOfYearEur: 0, prepaymentsEur: 0, balanceEur },
  cashAccountingAllowed: true,
  smallBusiness: SMALL_OK,
  inputVatCorrections: [],
})

/** The routes the overview reads, with honest defaults; a test overrides what it is about. */
export function useBusinessDefaults(profile: BusinessProfileDto = BASE_PROFILE, book: BookDto = EMPTY_BOOK) {
  server.use(
    http.get(BASE_URL, () => HttpResponse.json(profile)),
    http.get(`${BASE_URL}/kataloge`, () => HttpResponse.json(CATALOGUES)),
    http.get(`${BASE_URL}/umsatzsteuer`, () => HttpResponse.json(VAT(0))),
    http.get(`${BASE_URL}/buch`, () => HttpResponse.json(book)),
    http.get(`${BASE_URL}/bank`, () => HttpResponse.json([])),
    http.get(`${BASE_URL}/abschluss`, () => HttpResponse.json({ mode: 'euer', integrity: { ok: true }, euer: { totals: { einnahmen: 0, ausgaben: 0 }, profit: { profitEur: 0 } }, bilanz: null })),
    http.get(`${BASE_URL}/gewerbesteuer`, () => HttpResponse.json({ status: 'entfaellt', reason: 'Freiberufler zahlen keine Gewerbesteuer.', priorYearLossRemainingEur: null })),
    http.get(`${BASE_URL}/firmenwagen/buchwerte`, () => HttpResponse.json({ kind: 'buch', totalCostsEur: 0, depreciationEur: null, leasingEur: 0, costsWithInputVatEur: 0, acquired: null })),
  )
}

/** The fill-in help's form list as the API gives it for a business without other income. */
export const BUSINESS_ELSTER_FORMS: ElsterFormEntryDto[] = [
  ...(['anlage-euer', 'anlage-s', 'anlage-g', 'ust-2-a', 'gewst-1-a'] as const).map((form) => ({ form, group: 'business' as const, instance: null })),
  ...(['est-1-a', 'anlage-sonstiges'] as const).map((form) => ({ form, group: 'income-tax' as const, instance: null })),
]

/** The ELSTER page reads its form list first; a test names the forms it is about. */
export function useElsterForms(forms: ElsterFormEntryDto[] = BUSINESS_ELSTER_FORMS, unconfirmed: string[] = []) {
  server.use(http.get(`${BASE_URL}/elster`, () => HttpResponse.json({ year: YEAR, forms, unconfirmed })))
}

export function renderBusiness(
  page: string | undefined,
  handlers: { person?: 'A' | 'B'; onOpenPage?: (p: string | undefined) => void; onBack?: () => void; onChangePerson?: (p: 'A' | 'B') => void; onChangeBusiness?: (b: number) => void; business?: number; payment?: PaymentReturn } = {},
): RenderResult {
  return renderWithQuery(
    <AuthClientProvider client={createAppAuthClient('http://localhost:3000')}>
    <BusinessScreen
      taxYear={YEAR}
      person={handlers.person ?? 'A'}
      {...(handlers.business ? { business: handlers.business } : {})}
      page={page}
      payment={handlers.payment}
      onBack={handlers.onBack ?? (() => {})}
      onOpenPage={handlers.onOpenPage ?? (() => {})}
      {...(handlers.onChangePerson ? { onChangePerson: handlers.onChangePerson } : {})}
      {...(handlers.onChangeBusiness ? { onChangeBusiness: handlers.onChangeBusiness } : {})}
    />
    </AuthClientProvider>,
  )
}

export const CATALOGUES = {
  professions: [{ key: 'architekt', label: 'Architekt/in' }, { key: 'arzt', label: 'Ärztin/Arzt' }],
  freeActivities: [{ key: 'kuenstlerisch', label: 'künstlerisch' }],
  assetCategories: [{ key: 'computer', label: 'Computer', years: 1, source: 'AfA-Tabelle AV' }, { key: 'car', label: 'Pkw', years: 6, source: 'AfA-Tabelle AV' }],
  bankPresets: ['sparkasse', 'ing', 'dkb', 'commerzbank'],
}
export function useCatalogues() {
  server.use(http.get(`${BASE_URL}/kataloge`, () => HttpResponse.json(CATALOGUES)))
}
