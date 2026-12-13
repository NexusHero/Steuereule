// The Kapital mask offers what follows from its own fields (ADR-0101 §22): Soli and church tax from the
// Kapitalertragsteuer, and an exemption order that covered the whole income. Nothing is written until pressed.
import { describe, it, expect } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { KapitalResponseDto } from '@steuereule/api-client'
import { CapitalScreen } from './CapitalScreen'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026
const CAPITAL_URL = `*/v1/steuerjahre/${TAX_YEAR}/kapital`

const base: KapitalResponseDto = {
  kapitalertraege: { kind: 'erfasst', value: 3000 },
  sparerPauschbetrag: { kind: 'erfasst', value: 1000 },
  kapitalertragsteuer: { kind: 'erfasst', value: 500 },
  solidaritaetszuschlag: { kind: 'offen' },
  kirchensteuer: { kind: 'offen' },
  requiredFields: ['kapitalertraege', 'sparerPauschbetrag', 'kapitalertragsteuer', 'solidaritaetszuschlag', 'kirchensteuer'],
  depot: { kind: 'deutscher-broker' },
  items: [],
  status: { kind: 'bestimmt', einnahmen: 3000, vorsorgeaufwand: 0, anrechnung: 0 },
  inhaber: null,
}

function serve(response: KapitalResponseDto, masterData: Record<string, unknown>) {
  const puts: Array<{ field: string; body: unknown }> = []
  server.use(
    http.get(CAPITAL_URL, () => HttpResponse.json(response)),
    http.get(`${CAPITAL_URL}/guenstigerpruefung`, () => HttpResponse.json(null)),
    http.get('*/v1/stammdaten', () => HttpResponse.json(masterData)),
    http.put(`${CAPITAL_URL}/:feld`, async ({ request, params }) => {
      puts.push({ field: String(params.feld), body: await request.json() })
      return HttpResponse.json(response)
    }),
  )
  return puts
}

describe('WithholdingSuggestions', () => {
  it('offers the Soli and a Berlin church member’s 9 % church tax from the Kapitalertragsteuer', async () => {
    const puts = serve(base, { religion: 'EV', plz: '10115' })
    renderWithQuery(<CapitalScreen taxYear={TAX_YEAR} />)
    const soli = await screen.findByTestId('kapital-soli-berechnet')
    expect(soli.textContent).toMatch(/28\s€/) // 5,5 % of 500 € = 27,50 €, whole euros rounded half up
    const church = await screen.findByTestId('kapital-kirchensteuer-berechnet')
    expect(church.textContent).toContain('9 %')
    fireEvent.click(church)
    await waitFor(() => expect(puts).toEqual([{ field: 'kirchensteuer', body: { kind: 'erfasst', value: 45 } }]))
  })

  it('offers 0 € church tax to someone in no church', async () => {
    const puts = serve(base, { religion: 'VD', plz: '10115' })
    renderWithQuery(<CapitalScreen taxYear={TAX_YEAR} />)
    fireEvent.click(await screen.findByTestId('kapital-kirchensteuer-berechnet'))
    await waitFor(() => expect(puts).toEqual([{ field: 'kirchensteuer', body: { kind: 'erfasst', value: 0 } }]))
  })

  it('fills the allowance and zero taxes when the exemption order covered income within the allowance', async () => {
    const small: KapitalResponseDto = {
      ...base,
      kapitalertraege: { kind: 'erfasst', value: 640 },
      sparerPauschbetrag: { kind: 'offen' },
      kapitalertragsteuer: { kind: 'offen' },
    }
    const puts = serve(small, { religion: null, plz: null })
    renderWithQuery(<CapitalScreen taxYear={TAX_YEAR} />)
    fireEvent.click(await screen.findByTestId('kapital-freistellung-reicht'))
    await waitFor(() =>
      expect(puts).toEqual([
        { field: 'sparerPauschbetrag', body: { kind: 'erfasst', value: 640 } },
        { field: 'kapitalertragsteuer', body: { kind: 'erfasst', value: 0 } },
        { field: 'solidaritaetszuschlag', body: { kind: 'erfasst', value: 0 } },
        { field: 'kirchensteuer', body: { kind: 'erfasst', value: 0 } },
      ]),
    )
  })

  it('offers nothing for income above the allowance without a recorded Kapitalertragsteuer, nor for a foreign broker', async () => {
    serve({ ...base, kapitalertragsteuer: { kind: 'offen' } }, { religion: 'EV', plz: '10115' })
    const { unmount } = renderWithQuery(<CapitalScreen taxYear={TAX_YEAR} />)
    await screen.findByTestId('kapital-kapitalertraege')
    expect(screen.queryByTestId('kapital-vorschlaege')).toBeNull()
    unmount()
    serve({ ...base, depot: { kind: 'auslaendischer-broker' }, requiredFields: ['kapitalertraege', 'sparerPauschbetrag'] }, { religion: 'EV', plz: '10115' })
    renderWithQuery(<CapitalScreen taxYear={TAX_YEAR} />)
    await screen.findByTestId('kapital-kapitalertraege')
    expect(screen.queryByTestId('kapital-vorschlaege')).toBeNull()
  })
})
