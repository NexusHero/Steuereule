// #651 — the tax class calculator: the four combinations side by side, the current one marked, one annual tax for
// all of them, the § 46 Abs. 2 Nr. 3a EStG duty, and the wage replacement hint. The figures are the core's own
// (compareTaxClasses), served through MSW in the wire shape of the endpoint.
import { describe, it, expect } from 'vitest'
import { screen, fireEvent, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { compareTaxClasses, formatEuro } from '@steuereule/core'
import type { TaxClassComparisonDto } from '@steuereule/api-client'
import { TaxClassComparisonScreen } from './TaxClassComparisonScreen'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026
const URL_PATTERN = `*/v1/steuerjahre/${TAX_YEAR}/steuerklassenvergleich`

function comparison(grossA: number, grossB: number, current: TaxClassComparisonDto['current'] = null): TaxClassComparisonDto {
  const { year: _year, ...core } = compareTaxClasses({ year: TAX_YEAR, partnerA: { annualGross: grossA }, partnerB: { annualGross: grossB }, ...(current ? { current } : {}) })
  return {
    kind: 'vergleich',
    consentMissing: false,
    prefill: { grossA, grossB },
    source: { grossA: 'lstb', grossB: 'kopplung' },
    ...core,
    variants: core.variants.map((v) => ({ ...v, partnerA: { ...v.partnerA }, partnerB: { ...v.partnerB } })),
  } as TaxClassComparisonDto
}

/** Serves `body` and records every requested URL. */
function mock(body: TaxClassComparisonDto | ((url: URL) => TaxClassComparisonDto)): URL[] {
  const seen: URL[] = []
  server.use(
    http.get(URL_PATTERN, ({ request }) => {
      const url = new URL(request.url)
      seen.push(url)
      return HttpResponse.json(typeof body === 'function' ? body(url) : body, { status: 200 })
    }),
  )
  return seen
}

describe('TaxClassComparisonScreen', () => {
  it('the couple 60.000 € / 25.000 € sees all four variants, the current one marked, and that III/V makes the return mandatory', async () => {
    const dto = comparison(60_000, 25_000, 'III/V')
    mock(dto)
    renderWithQuery(<TaxClassComparisonScreen taxYear={TAX_YEAR} />)

    for (const combination of ['III/V', 'V/III', 'IV/IV', 'IV/IV-Faktor']) {
      expect(await screen.findByTestId(`variante-${combination}`)).toBeTruthy()
    }
    const current = screen.getByTestId('variante-III/V')
    expect(within(current).getByTestId('variante-aktuell')).toBeTruthy()
    expect(within(screen.getByTestId('variante-IV/IV')).queryByTestId('variante-aktuell')).toBeNull()
    expect(within(current).getByTestId('pflichtveranlagung').textContent).toMatch(/Pflicht/)
    expect(within(screen.getByTestId('variante-IV/IV')).queryByTestId('pflichtveranlagung')).toBeNull()
    expect(within(screen.getByTestId('variante-IV/IV-Faktor')).getByTestId('pflichtveranlagung')).toBeTruthy()
    // One tax for the year, shown once; the difference is timing.
    expect(screen.getByTestId('jahressteuer').textContent).toBe(formatEuro(dto.annualTax!.total))
    expect(screen.getByTestId('zeitpunkt-hinweis')).toBeTruthy()
    expect(screen.getByTestId('lohnersatz-hinweis')).toBeTruthy()
  })

  it('III/V ends in a back payment, IV/IV in a refund, each said in words', async () => {
    mock(comparison(60_000, 25_000))
    renderWithQuery(<TaxClassComparisonScreen taxYear={TAX_YEAR} />)
    expect((await screen.findByTestId('variante-III/V')).textContent).toMatch(/Nachzahlung/)
    expect(screen.getByTestId('variante-IV/IV').textContent).toMatch(/Erstattung/)
  })

  it('without the partner’s consent the wage is typed in, and the request carries it', async () => {
    const seen = mock((url) =>
      url.searchParams.has('bruttoB')
        ? { ...comparison(60_000, Number(url.searchParams.get('bruttoB'))), consentMissing: true, source: { grossA: 'lstb', grossB: 'eingabe' } }
        : { kind: 'offen', missing: ['bruttoB'], consentMissing: true, prefill: { grossA: 60_000, grossB: null } },
    )
    renderWithQuery(<TaxClassComparisonScreen taxYear={TAX_YEAR} />)
    expect(await screen.findByTestId('zustimmung-fehlt')).toBeTruthy()
    await waitFor(() => expect((screen.getByTestId('brutto-a') as HTMLInputElement).value).toBe('60.000'))
    fireEvent.change(screen.getByTestId('brutto-b'), { target: { value: '25.000' } })
    expect(await screen.findByTestId('variante-III/V')).toBeTruthy()
    expect(seen.at(-1)?.searchParams.get('bruttoB')).toBe('25000')
  })

  it('equal wages: the factor variant is shown as not available', async () => {
    mock(comparison(40_000, 40_000))
    renderWithQuery(<TaxClassComparisonScreen taxYear={TAX_YEAR} />)
    expect((await screen.findByTestId('variante-IV/IV-Faktor')).textContent).toMatch(/kein Faktor/i)
  })

  it('a year without an official BMF pseudocode is named, with the years there are', async () => {
    mock({ kind: 'nicht-moeglich', reason: 'jahr-ohne-pap', supportedYears: [2025, 2026] })
    renderWithQuery(<TaxClassComparisonScreen taxYear={TAX_YEAR} />)
    expect((await screen.findByTestId('nicht-moeglich')).textContent).toContain('2025 und 2026')
  })

  it('a wage that is no amount is said, and not sent', async () => {
    const seen = mock({ kind: 'offen', missing: ['bruttoA', 'bruttoB'], consentMissing: false, prefill: { grossA: null, grossB: null } })
    renderWithQuery(<TaxClassComparisonScreen taxYear={TAX_YEAR} />)
    await screen.findByTestId('brutto-a')
    fireEvent.change(screen.getByTestId('brutto-a'), { target: { value: 'viel' } })
    expect(await screen.findByTestId('brutto-a-ungueltig')).toBeTruthy()
    expect(seen.every((url) => !url.searchParams.has('bruttoA'))).toBe(true)
  })
})
