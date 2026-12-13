// What the confirmation screen shows for each kind of value and source, and how it behaves when
// loading or saving fails: errors are said, never swallowed.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ConfirmationResponseDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { ConfirmationScreen } from './ConfirmationScreen'
import { renderWithQuery } from '../../../test/test-render'

const URL_OVERVIEW = '*/v1/steuerjahre/2025/bestaetigung'

function renderScreen() {
  const onBack = vi.fn()
  const onOpenScreen = vi.fn()
  renderWithQuery(<ConfirmationScreen year={2025} onBack={onBack} onOpenScreen={onOpenScreen} />)
  return { onBack, onOpenScreen }
}

const value = (over: object) => ({ key: 'k', screen: 'lstb', instance: null, instanceLabel: null, version: 'v1', field: 'lohnsteuer', value: '1', provenance: { kind: 'nutzer' }, confirmed: false, proposal: null, ...over })
const serve = (data: ConfirmationResponseDto) => server.use(http.get(URL_OVERVIEW, () => HttpResponse.json(data)))

describe('ConfirmationScreen loading', () => {
  it('shows a loading state, then an honest error that reloads on retry', async () => {
    let healthy = false
    server.use(http.get(URL_OVERVIEW, () => (healthy ? HttpResponse.json({ annexes: [] }) : HttpResponse.json(null, { status: 500 }))))
    renderScreen()
    expect(screen.getByLabelText('Wird geladen …')).toBeTruthy()

    expect(await screen.findByText('Die Werte zum Prüfen konnten nicht geladen werden.')).toBeTruthy()
    healthy = true
    fireEvent.click(screen.getByText('Noch mal versuchen'))
    expect(await screen.findByText('Alles bestätigt.')).toBeTruthy()
  })

  it('goes back from the app bar', async () => {
    serve({ annexes: [], tasks: [] })
    const { onBack } = renderScreen()
    fireEvent.click(await screen.findByTestId('bestaetigung-zurueck'))
    expect(onBack).toHaveBeenCalledOnce()
  })
})

describe('ConfirmationScreen values', () => {
  it('words the pension values: the Rentenart by name, years without a currency, unreadable and empty as such', async () => {
    serve({
      annexes: [
        {
          annex: 'anlageR',
          unconfirmed: 0,
          values: [
            value({ key: 'a', screen: 'rente', field: 'rentenart', value: 'GesetzlicheRente' }),
            value({ key: 'b', screen: 'rente', field: 'rentenbeginnJahr', value: '2019' }),
            value({ key: 'c', screen: 'rente', field: 'jahresbetrag', value: 'unklar' }),
            value({ key: 'd', screen: 'rente', field: 'alterBeiRentenbeginn', value: null }),
            value({ key: 'e', screen: 'rente', field: 'jahresbetrag', value: 'abc' }),
          ],
        },
      ],
    } as ConfirmationResponseDto)
    renderScreen()

    expect(await screen.findByText('Anlage R')).toBeTruthy()
    expect(screen.getByText('Alles bestätigt – nur Vorschläge offen')).toBeTruthy()
    expect(screen.getByText('Rentenart')).toBeTruthy()
    expect(screen.getByText('Gesetzliche Rente')).toBeTruthy()
    expect(screen.getByText('2019')).toBeTruthy()
    expect(screen.getByText('unlesbar')).toBeTruthy()
    expect(screen.getByText('leer')).toBeTruthy()
    expect(screen.getByText('abc')).toBeTruthy()
  })

  it('names capital and letting fields, and shows any other screen’s field by its own name', async () => {
    serve({
      annexes: [
        {
          annex: 'anlageKap',
          unconfirmed: 2,
          values: [
            value({ key: 'a', screen: 'kapital', field: 'kapitalertraege', value: '1200' }),
            value({ key: 'b', screen: 'vermietung', field: 'mieteinnahmen', value: '9000' }),
            value({ key: 'c', screen: 'kind', field: 'firstName', value: 'Lio' }),
          ],
        },
      ],
    } as ConfirmationResponseDto)
    renderScreen()

    expect(await screen.findByText(/Kapitalerträge vor Abzug des Sparer-Pauschbetrags/)).toBeTruthy()
    expect(screen.getByText('1.200 €')).toBeTruthy()
    expect(screen.getByText('Vorname')).toBeTruthy()
    expect(screen.queryByText('firstName')).toBeNull()
    expect(screen.getByText('2 Werte unbestätigt')).toBeTruthy()
  })

  it('says where a value comes from: a receipt, an assistant reading a receipt', async () => {
    serve({
      annexes: [
        {
          annex: 'anlageN',
          unconfirmed: 1,
          values: [
            value({ key: 'a', provenance: { kind: 'beleg' } }),
            value({ key: 'b', provenance: { kind: 'assistent', name: 'Claude', receiptId: 'r1' } }),
          ],
        },
      ],
    } as ConfirmationResponseDto)
    renderScreen()
    expect(await screen.findByText('Aus Beleg')).toBeTruthy()
    expect(screen.getByText('Assistent: Claude, aus Beleg')).toBeTruthy()
  })

  it('offers no way to change an Anlage that holds no values', async () => {
    serve({ annexes: [{ annex: 'anlageV', unconfirmed: 0, values: [] }], tasks: [] } as ConfirmationResponseDto)
    renderScreen()
    await screen.findByText('Anlage V')
    expect(screen.queryByTestId('aendern-anlageV')).toBeNull()
    expect(screen.queryByTestId('bestaetige-anlageV')).toBeNull()
  })
})

describe('ConfirmationScreen failing saves', () => {
  const OPEN: ConfirmationResponseDto = { annexes: [{ annex: 'anlageN', unconfirmed: 1, values: [value({})] }] } as ConfirmationResponseDto

  it('says so when the server refuses to confirm, and clears the message on the next try', async () => {
    let ok = false
    server.use(
      http.get(URL_OVERVIEW, () => HttpResponse.json(OPEN)),
      http.put(`${URL_OVERVIEW}/anlagen/anlageN`, () => (ok ? HttpResponse.json(OPEN) : HttpResponse.json({}, { status: 500 }))),
    )
    renderScreen()
    fireEvent.click(await screen.findByTestId('bestaetige-anlageN'))
    expect(await screen.findByText('Bei uns ist gerade etwas schiefgelaufen. Versuch es gleich noch mal.')).toBeTruthy()

    ok = true
    fireEvent.click(screen.getByTestId('bestaetige-anlageN'))
    await waitFor(() => expect(screen.queryByText('Bei uns ist gerade etwas schiefgelaufen. Versuch es gleich noch mal.')).toBeNull())
  })

  it('says so when the network fails while confirming', async () => {
    server.use(
      http.get(URL_OVERVIEW, () => HttpResponse.json(OPEN)),
      http.put(`${URL_OVERVIEW}/anlagen/anlageN`, () => HttpResponse.error()),
    )
    renderScreen()
    fireEvent.click(await screen.findByTestId('bestaetige-anlageN'))
    expect(await screen.findByText('Keine Verbindung zum Server. Prüf dein Internet und versuch es noch mal.')).toBeTruthy()
  })
})

describe('ConfirmationScreen Person B (ADR-0054)', () => {
  it('marks a value of Person B and decides her proposal in her data', async () => {
    let decided: unknown = null
    serve({
      annexes: [
        {
          annex: 'anlageN',
          unconfirmed: 0,
          values: [
            value({ key: 'lstb.lohnsteuer', confirmed: true, proposal: { value: '720', provenance: { kind: 'assistent', name: 'Claude' } } }),
            value({ key: 'lstb.lohnsteuer', person: 'B', confirmed: true, proposal: { value: '820', provenance: { kind: 'assistent', name: 'Claude' } } }),
          ],
        },
      ],
    } as ConfirmationResponseDto)
    server.use(
      http.put('*/v1/steuerjahre/2025/bestaetigung/vorschlaege/:key', async ({ request }) => {
        decided = await request.json()
        return HttpResponse.json({ annexes: [] })
      }),
    )
    renderScreen()
    expect(await screen.findByText('Person B')).toBeTruthy()
    fireEvent.click(screen.getByTestId('vorschlag-annehmen-B-lstb.lohnsteuer'))
    await waitFor(() => expect(decided).toEqual({ decision: 'annehmen', person: 'B' }))
  })
})

describe('ConfirmationScreen booking drafts of the assistant (#549)', () => {
  const booking = JSON.stringify({ date: '2025-05-02', documentNumber: 'Q-17', text: 'Büromaterial', lines: [{ account: '4930', side: 'debit', amount: 11900, taxKey: 'vst19' }, { account: '1200', side: 'credit', amount: 11900 }] })

  it('shows the managed partner and the named business of the stored draft', async () => {
    const instance = 'betrieb-B2-entwurf-1'
    serve({ annexes: [{ annex: 'anlageEuer', unconfirmed: 0, values: [
      value({ key: `buchung:${instance}.entry`, screen: 'buchung', instance, field: 'entry', value: null, confirmed: true, proposal: { value: booking, provenance: { kind: 'assistent', name: 'Claude' } } }),
    ] }] } as ConfirmationResponseDto)
    server.use(
      http.get('*/v1/steuerjahre/2025/kopplung', () => HttpResponse.json({ personB: { firstName: 'Mira' } })),
      http.get('*/v1/steuerjahre/2025/selbststaendig/betriebe', ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.get('person') === 'B' ? [{ business: 2, name: 'Onlineshop' }] : [])),
    )
    renderScreen()
    expect(await screen.findByText('Mira · Onlineshop (Betrieb 2)')).toBeTruthy()
  })

  it('shows the draft as a booking, says nothing is booked yet, and posts it only on Übernehmen', async () => {
    let decided: unknown = null
    serve({
      annexes: [
        {
          annex: 'anlageEuer',
          unconfirmed: 0,
          values: [value({ key: 'buchung:entwurf-1.entry', screen: 'buchung', instance: 'entwurf-1', field: 'entry', value: null, confirmed: true, proposal: { value: booking, provenance: { kind: 'assistent', name: 'Claude' } } })],
        },
      ],
    } as ConfirmationResponseDto)
    server.use(
      http.get('*/v1/steuerjahre/2025/selbststaendig/betriebe', () => HttpResponse.json([{ business: 1, name: null }])),
      http.put('*/v1/steuerjahre/2025/bestaetigung/vorschlaege/:key', async ({ request }) => {
        decided = await request.json()
        return HttpResponse.json({ annexes: [] })
      }),
    )
    renderScreen()
    expect(await screen.findByText('Buchung')).toBeTruthy()
    expect(screen.getByText('Person A · Betrieb 1')).toBeTruthy()
    expect(screen.getByText('Assistent: Claude schlägt diese Buchung vor: 02.05.2025 · Büromaterial · Beleg Q-17 · 119,00 €. Gebucht wird erst, wenn du sie übernimmst.')).toBeTruthy()
    // No raw JSON and no "Selbst eingetragen" for the empty place the draft waits in.
    expect(screen.queryByText(/"documentNumber"/)).toBeNull()
    expect(screen.queryByText('Selbst eingetragen')).toBeNull()
    expect(screen.queryByTestId('aendern-anlageEuer')).toBeNull()
    fireEvent.click(screen.getByTestId('vorschlag-annehmen-buchung:entwurf-1.entry'))
    await waitFor(() => expect(decided).toEqual({ decision: 'annehmen' }))
  })
})
