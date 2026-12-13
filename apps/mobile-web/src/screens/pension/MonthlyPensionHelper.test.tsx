// The pension mask works out the year's amount from the December payment (ADR-0101 §22): the months before
// July at last year's Rentenwert. Offered on a click; nothing is stored until it is pressed.
import { describe, it, expect } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { PensionResponseDto } from '@steuereule/api-client'
import { PensionerScreen } from './PensionerScreen'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026
const PENSION_URL = `*/v1/steuerjahre/${TAX_YEAR}/rente`

const open = (kind: PensionResponseDto['kind'], startYear: number): PensionResponseDto => ({
  kind,
  jahresbetrag: { kind: 'offen' },
  rentenbeginnJahr: { kind: 'erfasst', value: startYear },
  alterBeiRentenbeginn: { kind: 'offen' },
  items: [],
  status: { kind: 'bestimmt', einnahmen: 0, vorsorgeaufwand: 0, anrechnung: 0 },
})

function serve(response: PensionResponseDto) {
  const bodies: unknown[] = []
  server.use(
    http.get(PENSION_URL, () => HttpResponse.json(response)),
    http.put(`${PENSION_URL}/jahresbetrag`, async ({ request }) => {
      bodies.push(await request.json())
      return HttpResponse.json(response)
    }),
  )
  return bodies
}

describe('MonthlyPensionHelper', () => {
  it('works out a whole year from 1.000 € in December 2026: six months at 959,31 €, six at 1.000 €', async () => {
    const bodies = serve(open('GesetzlicheRente', 2015))
    renderWithQuery(<PensionerScreen taxYear={TAX_YEAR} />)
    fireEvent.change(await screen.findByTestId('rente-monatsrente-betrag'), { target: { value: '1.000,00' } })
    const take = await screen.findByTestId('rente-monatsrente-uebernehmen')
    expect(take.textContent).toContain('11.756')
    fireEvent.click(take)
    await waitFor(() => expect(bodies).toEqual([{ kind: 'erfasst', value: 11756 }]))
  })

  it('asks for the first month when the pension began in the year', async () => {
    serve(open('GesetzlicheRente', TAX_YEAR))
    renderWithQuery(<PensionerScreen taxYear={TAX_YEAR} />)
    fireEvent.change(await screen.findByTestId('rente-monatsrente-betrag'), { target: { value: '1500' } })
    expect(screen.queryByTestId('rente-monatsrente-uebernehmen')).toBeNull()
    fireEvent.change(screen.getByTestId('rente-monatsrente-erster-monat'), { target: { value: '9' } })
    expect((await screen.findByTestId('rente-monatsrente-uebernehmen')).textContent).toContain('6.000')
  })

  it.each([
    ['a company pension, which does not follow the Rentenwert', 'Betriebsrente'],
    ['a survivors’ pension, set against the survivor’s income anew each July', 'WitwenWaisenrente'],
  ] as const)('offers nothing for %s', async (_, kind) => {
    serve(open(kind, 2015))
    renderWithQuery(<PensionerScreen taxYear={TAX_YEAR} />)
    await screen.findByText('Jahresbetrag der Rente')
    expect(screen.queryByTestId('rente-monatsrente')).toBeNull()
  })
})
