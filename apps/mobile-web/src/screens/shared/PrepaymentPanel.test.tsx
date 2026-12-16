// #652 (§ 37 Abs. 3 EStG, ADR-0119): the page of the income tax prepayments shows the server's proposal,
// sends the notice the user types, and the cockpit/book hint appears only with a proposal or an invitation.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { PrepaymentStateDto, PutPrepaymentNoticeDto } from '@steuereule/api-client'
import { noPrepaymentNotice, server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { PrepaymentPanel } from './PrepaymentPanel'
import { PrepaymentHint } from './PrepaymentHint'

const ROUTE = '*/v1/steuerjahre/:jahr/vorauszahlungen'

const REDUCE: PrepaymentStateDto = {
  year: 2026,
  notice: { noticeDate: '2025-11-14', amountsEur: [2500, 2500, 2500, 2500] },
  nextDueDate: '2026-06-10',
  projectedFromMonths: 3,
  proposal: {
    kind: 'reduce',
    fixedEur: 10000,
    targetEur: 5100,
    differenceEur: -4900,
    belowMinimum: false,
    expectedTax: { from: 4200, to: 5100 },
    dates: [
      { date: '2026-03-10', fixedEur: 2500, proposedEur: 2500, open: false },
      { date: '2026-06-10', fixedEur: 2500, proposedEur: 866, open: true },
      { date: '2026-09-10', fixedEur: 2500, proposedEur: 866, open: true },
      { date: '2026-12-10', fixedEur: 2500, proposedEur: 868, open: true },
    ],
  },
  reasons: [{ label: 'Gewinn aus selbständiger Arbeit 2026, hochgerechnet aus den Buchungen Januar bis März', amountEur: 21000 }],
  letter: 'Antrag auf Herabsetzung der Einkommensteuer-Vorauszahlungen 2026 (§ 37 Abs. 3 EStG)',
}

function serve(state: PrepaymentStateDto) {
  server.use(http.get(ROUTE, () => HttpResponse.json(state)))
}

afterEach(() => server.resetHandlers())

describe('PrepaymentPanel', () => {
  it('without a notice: an empty form, the next due date and no proposal', async () => {
    serve(noPrepaymentNotice(2026))
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    expect((await screen.findByTestId('vorauszahlungen-vorschlag')).textContent).toBe('Noch kein Bescheid eingetragen.')
    expect(screen.getByTestId('vorauszahlungen-naechster-termin').textContent).toBe('Nächster Termin: 10.03.2026')
    expect((screen.getByTestId('vorauszahlungen-betrag-1') as HTMLInputElement).value).toBe('')
    expect(screen.queryByTestId('vorauszahlungen-schreiben')).toBeNull()
  })

  it('offers to replace a retained zero only for the unchanged saved notice', async () => {
    const writes: PutPrepaymentNoticeDto[] = []
    let stored: PrepaymentStateDto = { ...REDUCE, nextDueDate: '2027-03-10', paidInInterviewEur: 0, noticeTotalEur: 10000 }
    server.use(
      http.get(ROUTE, () => HttpResponse.json(stored)),
      http.put(ROUTE, async ({ request }) => {
        writes.push((await request.json()) as PutPrepaymentNoticeDto)
        stored = REDUCE
        return HttpResponse.json(stored)
      }),
    )
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    const prompt = await screen.findByTestId('vorauszahlungen-abweichung')
    expect(prompt.textContent).toMatch(/0\s€.*10\.000\s€/)
    expect(screen.queryByTestId('vorauszahlungen-naechster-termin')).toBeNull()
    expect(screen.queryByTestId('vorauszahlungen-kalender')).toBeNull()
    const first = screen.getByTestId('vorauszahlungen-betrag-1')
    fireEvent.change(first, { target: { value: '2501' } })
    expect(screen.queryByTestId('vorauszahlungen-uebernehmen')).toBeNull()
    fireEvent.change(first, { target: { value: '2.500' } })
    expect(writes).toEqual([])
    fireEvent.click(screen.getByTestId('vorauszahlungen-uebernehmen'))
    await waitFor(() => expect(writes).toEqual([{ ...REDUCE.notice, replacePaidEur: 0 }]))
    await waitFor(() => expect(screen.queryByTestId('vorauszahlungen-abweichung')).toBeNull())
  })

  it('distinguishes a voluntary increase from a reduction and hides a missing projection', async () => {
    serve({ ...REDUCE, proposal: { kind: 'increase', fixedEur: 10000, targetEur: 14000, differenceEur: 4000,
      expectedTax: { from: 14000, to: 15000 } }, projectedFromMonths: null, letter: 'Erhöhung 2026' })
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    const panel = await screen.findByTestId('vorauszahlungen-vorschlag')
    expect(panel.textContent).toContain('Erhöhung empfohlen')
    expect(panel.textContent).toContain('14.000')
    expect(screen.queryByText(/aufs Jahr hochgerechnet/)).toBeNull()
    fireEvent.click(screen.getByTestId('vorauszahlungen-schreiben-umschalten'))
    expect(screen.getByText('Erhöhung 2026')).toBeTruthy()
  })

  it('shows the minimum and no letter when a reduction removes all instalments', async () => {
    serve({ ...REDUCE, proposal: { kind: 'reduce', belowMinimum: true, targetEur: 0 }, letter: null })
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    expect(await screen.findByText(/Unter 400/)).toBeTruthy()
    expect(screen.queryByTestId('vorauszahlungen-schreiben-umschalten')).toBeNull()
  })

  it('a reduction: the new amount of each open date, the projection and the letter', async () => {
    serve(REDUCE)
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    await screen.findByTestId('vorauszahlungen-termine')
    expect(screen.queryByTestId('vorauszahlungen-termin-2026-03-10')).toBeNull()
    expect(screen.getByTestId('vorauszahlungen-termin-2026-06-10').textContent).toMatch(/^10\.06\.2026: 866\s€ statt 2\.500\s€$/)
    expect(screen.getByTestId('vorauszahlungen-termin-2026-12-10').textContent).toMatch(/868\s€/)
    expect(screen.getByText(/aus 3 Monaten aufs Jahr hochgerechnet/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('vorauszahlungen-schreiben-umschalten'))
    expect(screen.getByTestId('vorauszahlungen-schreiben-text').textContent).toContain('Antrag auf Herabsetzung der Einkommensteuer-Vorauszahlungen 2026')
    expect((screen.getByTestId('vorauszahlungen-betrag-2') as HTMLInputElement).value).toBe('2500')
  })

  it('names why nothing is proposed while the estimate covers the prepayments', async () => {
    serve({ ...REDUCE, projectedFromMonths: null, letter: null, proposal: { kind: 'none', reason: 'range-covers', fixedEur: 10000, expectedTax: { from: 8000, to: 12000 } } })
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    expect((await screen.findByTestId('vorauszahlungen-vorschlag')).textContent).toMatch(/^Die Vorauszahlungen passen zur Schätzung \(8\.000–12\.000\s€\)\. Eine Anpassung ist nicht nötig\.$/)
  })

  it('sends the notice as typed, says it is saved and shows the proposal of the stored notice', async () => {
    // The server's state after the save: the read that follows returns the stored notice and its proposal.
    let stored: PrepaymentStateDto = noPrepaymentNotice(2026)
    const bodies: PutPrepaymentNoticeDto[] = []
    server.use(
      http.get(ROUTE, () => HttpResponse.json(stored)),
      http.put(ROUTE, async ({ request }) => {
        bodies.push((await request.json()) as PutPrepaymentNoticeDto)
        stored = REDUCE
        return HttpResponse.json(REDUCE)
      }),
    )
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    fireEvent.change(await screen.findByTestId('vorauszahlungen-datum'), { target: { value: '14.11.2025' } })
    for (const i of [1, 2, 3, 4]) fireEvent.change(screen.getByTestId(`vorauszahlungen-betrag-${i}`), { target: { value: '2500' } })
    fireEvent.click(screen.getByTestId('vorauszahlungen-speichern'))
    await waitFor(() => expect(bodies).toEqual([{ noticeDate: '2025-11-14', amountsEur: [2500, 2500, 2500, 2500] }]))
    await screen.findByTestId('vorauszahlungen-termine')
    expect(screen.getByTestId('vorauszahlungen-rueckmeldung').textContent).toBe('Gespeichert')
    expect((screen.getByTestId('vorauszahlungen-betrag-1') as HTMLInputElement).value).toBe('2500')
  })

  it('displays stored cents and accepts grouped input without rounding', async () => {
    serve({ ...REDUCE, notice: { noticeDate: null, amountsEur: [2500.01, null, null, null] } })
    const seen = vi.fn()
    server.use(http.put(ROUTE, async ({ request }) => {
      seen(await request.json())
      return HttpResponse.json(REDUCE)
    }))
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    const field = await screen.findByTestId('vorauszahlungen-betrag-1') as HTMLInputElement
    expect(field.value).toBe('2500,01')
    fireEvent.change(field, { target: { value: '2.500,02' } })
    fireEvent.click(screen.getByTestId('vorauszahlungen-speichern'))
    await waitFor(() => expect(seen).toHaveBeenCalledWith({ noticeDate: null, amountsEur: [2500.02, null, null, null] }))
  })

  it.each(['viel', '12,345', '100.000.000,01'])('refuses invalid amount %s and sends nothing', async (value) => {
    serve(noPrepaymentNotice(2026))
    const put = vi.fn()
    server.use(http.put(ROUTE, () => (put(), HttpResponse.json(REDUCE))))
    renderWithQuery(<PrepaymentPanel taxYear={2026} />)
    fireEvent.change(await screen.findByTestId('vorauszahlungen-betrag-1'), { target: { value } })
    fireEvent.click(screen.getByTestId('vorauszahlungen-speichern'))
    expect((await screen.findByTestId('vorauszahlungen-rueckmeldung')).textContent).toBe('Bitte gib jeden Betrag mit höchstens zwei Nachkommastellen ein, zum Beispiel 1.234,56 €.')
    expect(put).not.toHaveBeenCalled()
  })
})

describe('PrepaymentHint', () => {
  it('shows the proposal and opens the page', async () => {
    serve(REDUCE)
    const onOpen = vi.fn()
    renderWithQuery(<PrepaymentHint taxYear={2026} invite={false} onOpen={onOpen} />)
    expect((await screen.findByTestId('vorauszahlungen-hinweis')).textContent).toMatch(/Vorauszahlungen 2026: Herabsetzung um 4\.900\s€ möglich/)
    fireEvent.click(screen.getByTestId('vorauszahlungen-hinweis-oeffnen'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('without a notice: invites to enter it only when asked to, else nothing', async () => {
    serve(noPrepaymentNotice(2026))
    const { unmount } = renderWithQuery(<PrepaymentHint taxYear={2026} invite onOpen={() => undefined} />)
    expect((await screen.findByTestId('vorauszahlungen-hinweis-eintragen')).textContent).toBe('Vorauszahlungsbescheid 2026 eintragen')
    unmount()
    const { client } = renderWithQuery(<PrepaymentHint taxYear={2026} invite={false} onOpen={() => undefined} />)
    await waitFor(() => expect(client.getQueryCache().getAll().every((query) => query.state.status === 'success')).toBe(true))
    expect(screen.queryByTestId('vorauszahlungen-hinweis-eintragen')).toBeNull()
    expect(screen.queryByTestId('vorauszahlungen-hinweis')).toBeNull()
  })
})
