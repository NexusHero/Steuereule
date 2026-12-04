// ADR-0121 rule 14: a confirmed value that differs from the tax office's report is a notice in the check, with both
// values in the field's own wording; without a retrieval set up the check asks nothing of the Belegabruf.
import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { PrefillDeviations } from './PrefillDeviations'

const YEAR = 2025

describe('PrefillDeviations (ADR-0121)', () => {
  it('names a differing confirmed value with what was entered and what was reported', async () => {
    server.use(
      http.get('*/v1/belegabruf', () => HttpResponse.json({ verfuegbar: true, status: 'aktiv', beantragtAm: null, briefErwartetAm: null, letzterAbrufAm: null })),
      http.get(`*/v1/steuerjahre/${YEAR}/belegabruf`, () =>
        HttpResponse.json({ meldungen: [], abweichungen: [{ key: 'lstb.bruttoarbeitslohn', gemeldet: '48000', eingetragen: '47500', meldungId: 'm1' }] }),
      ),
    )
    renderWithQuery(<PrefillDeviations taxYear={YEAR} />)
    const line = await screen.findByTestId('plausibilitaet-belegabruf-lstb.bruttoarbeitslohn')
    expect(line.textContent).toMatch(/eingetragen 47\.500.*gemeldet 48\.000/)
    expect(screen.getByTestId('plausibilitaet-belegabruf').textContent).toContain('hält den Ausdruck nicht auf')
  })

  it('stays away and never asks for the year while no retrieval is set up', async () => {
    let asked = 0
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/belegabruf`, () => { asked += 1; return HttpResponse.json({ meldungen: [], abweichungen: [] }) }))
    renderWithQuery(<PrefillDeviations taxYear={YEAR} />)
    await waitFor(() => expect(screen.queryByTestId('plausibilitaet-belegabruf')).toBeNull())
    expect(asked).toBe(0)
  })
})
