// The Riester income of the year before is worked back from that year's wage tax certificate when the app holds it
// (ADR-0101 §22): offered above the field, it fills the field when pressed and is saved like a typed amount.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { CatalogScreen } from './CatalogScreen'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026
/** The page answered up to the Riester income, as the user reaches it. */
const ANSWERED = { spenden: 'Nein', 'kv-pv': 'Nein', riester: 'Ja', 'riester-betrag': '600', 'riester-art': 'Unmittelbar' }
const field = (value: number | null) => (value === null ? { kind: 'offen' } : { kind: 'erfasst', value })

function serve(priorWage: number | null, pensionContribution: number | null) {
  const posted: unknown[] = []
  const answered = { lstb: false, lines: false }
  server.use(
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
      HttpResponse.json({ answers: ANSWERED, nextStep: { kind: 'question', id: 'riester-einnahmen-vorjahr' }, openItems: 1 }),
    ),
    http.get(`*/v1/steuerjahre/${TAX_YEAR - 1}/interview`, () => HttpResponse.json({ answers: {}, nextStep: { kind: 'done' }, openItems: 0 })),
    http.get(`*/v1/steuerjahre/${TAX_YEAR - 1}/lstb`, () => {
      answered.lstb = true
      return HttpResponse.json({ bruttoarbeitslohn: field(priorWage), lohnsteuer: field(null), sozialversicherung: field(null), state: { kind: 'unvollstaendig', open: [], unclear: [] } })
    }),
    http.get(`*/v1/steuerjahre/${TAX_YEAR - 1}/lstb-zeilen`, () => {
      answered.lines = true
      return HttpResponse.json({
        rvArbeitnehmer: pensionContribution, rvArbeitgeber: null, kvArbeitnehmer: null, pvArbeitnehmer: null, avArbeitnehmer: null, zuschussPv: null,
        solidaritaetszuschlag: null, zuschuesseKvPv: null, zuschussKv: null, sozialversicherung: null, subsidyOpen: false,
      })
    }),
    http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, async ({ request }) => {
      posted.push(await request.json())
      return HttpResponse.json({ nextStep: { kind: 'done' }, openItems: 0 })
    }),
  )
  return { posted, answered }
}

describe('CatalogScreen — Riester income from last year’s wage tax certificate', () => {
  it('fills the income worked back from last year’s pension contribution and saves it', async () => {
    // 50.000 € gross, 2.000 € of it into a Direktversicherung: 4.464 € contribution = 48.000 € bearing it.
    const { posted } = serve(50000, 4464)
    renderWithQuery(<CatalogScreen entry="sonderausgaben" focusStep="riester-einnahmen-vorjahr" taxYear={TAX_YEAR} revisit onDone={() => {}} />)
    const take = await screen.findByTestId('riester-einnahmen-aus-lstb')
    expect(take.textContent).toContain('2025')
    fireEvent.click(take)
    expect((screen.getByTestId('katalog-input-riester-einnahmen-vorjahr') as HTMLInputElement).value).toBe('48000')
    fireEvent.click(screen.getByTestId('katalog-submit-riester-einnahmen-vorjahr'))
    await waitFor(() => expect(posted).toEqual([expect.objectContaining({ questionId: 'riester-einnahmen-vorjahr', value: '48000' })]))
  })

  it('caps a wage above the pension contribution ceiling at the ceiling', async () => {
    serve(120000, 8983.8)
    renderWithQuery(<CatalogScreen entry="sonderausgaben" focusStep="riester-einnahmen-vorjahr" taxYear={TAX_YEAR} revisit onDone={() => {}} />)
    fireEvent.click(await screen.findByTestId('riester-einnahmen-aus-lstb'))
    expect((screen.getByTestId('katalog-input-riester-einnahmen-vorjahr') as HTMLInputElement).value).toBe('96600')
  })

  it.each([
    ['without last year’s wage', null, 4464],
    ['without last year’s pension contribution', 50000, null],
    ['for a Midijob, whose employee share is reduced', 20000, 1300],
  ] as const)('offers nothing %s', async (_, wage, contribution) => {
    const { answered } = serve(wage, contribution)
    renderWithQuery(<CatalogScreen entry="sonderausgaben" focusStep="riester-einnahmen-vorjahr" taxYear={TAX_YEAR} revisit onDone={() => {}} />)
    await screen.findByTestId('katalog-input-riester-einnahmen-vorjahr')
    // Both answers arrived and rendered: no button now means none is offered, not one still loading.
    await waitFor(() => expect(answered).toEqual({ lstb: true, lines: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId('riester-einnahmen-aus-lstb')).toBeNull()
  })
})
