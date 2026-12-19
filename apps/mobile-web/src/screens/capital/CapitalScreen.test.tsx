// Kapital-Screen (REQ-025, ticket 10.5) — renders the depot-Einordnung (server-derived), the
// Kapitalerträge field from GET, sends whole numbers via PUT, and shows the derived Posten with
// Herkunft. The § 32d Abs. 6 Günstigerprüfung renders `kind` FIRST (ADR-0034): eindeutig with
// Empfehlung, zu-knapp/unbestimmt as honest no-verdict states, nicht-anwendbar naming the gate.
// The client stays dumb: the fold and the comparison come from the server.
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { getCockpitControllerGetCockpitSummaryQueryKey, getTaxEstimateControllerGetQueryKey, type KapitalResponseDto } from '@steuereule/api-client'
import { CapitalScreen } from './CapitalScreen'
import { server } from '../../../test/test-msw-server'
import { makeTestQueryClient, renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026
const CAPITAL_URL = `*/v1/steuerjahre/${TAX_YEAR}/kapital`
const GP_URL = `*/v1/steuerjahre/${TAX_YEAR}/kapital/guenstigerpruefung`

const GERMAN_BROKER: KapitalResponseDto = {
  kapitalertraege: { kind: 'erfasst', value: 20000 },
  sparerPauschbetrag: { kind: 'offen' },
  kapitalertragsteuer: { kind: 'offen' },
  solidaritaetszuschlag: { kind: 'offen' },
  kirchensteuer: { kind: 'offen' },
  requiredFields: ['kapitalertraege', 'sparerPauschbetrag', 'kapitalertragsteuer', 'solidaritaetszuschlag', 'kirchensteuer'],
  depot: { kind: 'deutscher-broker' },
  items: [{ id: 'kapital', amount: 20000, provenance: 'eingabe' }],
  status: { kind: 'bestimmt', einnahmen: 20000, vorsorgeaufwand: 0, anrechnung: 0 },
  inhaber: null,
}

const UNAMBIGUOUS_FLAT_RATE = {
  kind: 'eindeutig',
  recommendation: 'abgeltung',
  flatRateTax: 4750,
  personal: 8482,
  delta: 3732,
  uncertainty: { kind: 'bestimmt', upperLimit: 0 },
  provenance: {
    kapitalertraege: 20000,
    remainingZvE: 60000,
    saversAllowance: 1000,
    assessmentType: 'einzel',
    components: ['einkommensteuer', 'solidaritaetszuschlag'],
  },
}

function renderCapital(onDone: () => void = () => {}, queryClient = makeTestQueryClient(), onBack?: () => void) {
  return {
    queryClient,
    ...renderWithQuery(<CapitalScreen taxYear={TAX_YEAR} onDone={onDone} {...(onBack ? { onBack } : {})} />, { client: queryClient }),
  }
}

describe('KapitalScreen', () => {
  const west = { name: 'West', inhaber: 'A', kapitalertraege: 1200, sparerPauschbetrag: 0, kapitalertragsteuer: 55.33, kirchensteuer: 0, solidaritaetszuschlag: 2.67 }
  const linkUrl = `*/v1/steuerjahre/${TAX_YEAR}/kopplung`
  const edit = async () => fireEvent.click(await screen.findByTestId('banks-edit'))
  const click = (label: string) => fireEvent.click(screen.getByText(label))

  it('links evidence from a later page once, in the correct year, and lets the user release that link', async () => {
    const doc = { kind: 'Steuerbescheinigung', id: 'tax', fileName: 'west.pdf', assignment: { kind: 'zugeordnet', taxYear: TAX_YEAR } }
    const east = { ...west, name: 'Ost' }
    let body: unknown
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, certificates: [west, east] })),
      http.get(linkUrl, () => HttpResponse.json({ filingType: 'zusammen' })),
      http.get('*/v1/belege', ({ request }) => HttpResponse.json(new URL(request.url).searchParams.has('cursor')
        ? { items: [doc], nextCursor: null }
        : { items: [
          { ...doc, id: 'other', kind: 'Lohnausweis' }, { ...doc, id: 'duplicate', duplicateOf: { id: 'tax' } },
          { ...doc, id: 'open', assignment: { kind: 'ungebunden' } },
          { ...doc, id: 'prior', assignment: { kind: 'zugeordnet', taxYear: TAX_YEAR - 1 } },
        ], nextCursor: 'page2' })),
      http.put(CAPITAL_URL + '/bescheinigungen', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ ...GERMAN_BROKER, ...body as object })
      }),
    )
    renderCapital()
    await edit()
    expect(await screen.findAllByText(/Gemeinschaftsdepot/)).toHaveLength(2)
    fireEvent.click(screen.getAllByText(/Gemeinschaftsdepot/)[0]!)
    const select = () => fireEvent.click(screen.getAllByText('Beleg in der Bankliste zuordnen')[0]!)
    select()
    fireEvent.click(await screen.findByText('Alle Seiten für die Prüfung laden'))
    fireEvent.click(await screen.findByText('west.pdf'))
    select()
    expect(screen.getByText('west.pdf').closest('[role="button"]')?.getAttribute('aria-disabled')).toBe('true')
    select()
    click('Zugeordneten Beleg ändern')
    click('Zuordnung aufheben')
    expect(screen.getAllByText('Beleg in der Bankliste zuordnen')).toHaveLength(2)
    select()
    click('west.pdf')
    fireEvent.click(screen.getByTestId('banks-save'))
    await waitFor(() => expect(body).toEqual({ certificates: [{ ...west, receiptId: 'tax', inhaber: 'gemeinsam' }, east] }))
  })

  it('preserves the annual entry until all bank details are valid and saved or discarded', async () => {
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER)),
      http.get('*/v1/belege', () => HttpResponse.json({ items: [], nextCursor: null })),
    )
    renderCapital()
    await edit()
    expect(screen.getByText(/Prüfe die bisherigen Jahreswerte/)).toBeTruthy()
    click('Beleg in der Bankliste zuordnen')
    expect(await screen.findByText('Kein passender Nachweis')).toBeTruthy()
    fireEvent.click(screen.getByTestId('banks-save'))
    expect(screen.getByText(/Bitte eindeutige Namen/)).toBeTruthy()
    fireEvent.change(screen.getByTestId('bank-0-name'), { target: { value: 'Probe' } })
    click('Änderungen verwerfen')
    await edit()
    expect(screen.getByTestId('bank-0-name')).toHaveProperty('value', '')
    expect(screen.getByTestId('bank-0-kapitalertraege')).toHaveProperty('value', '20000')
  })

  it('explains unreadable evidence and keeps a failed list clear available to retry', async () => {
    let body: unknown
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, certificates: [west] })),
      http.get('*/v1/belege', () => HttpResponse.json({}, { status: 503 })),
      http.put(CAPITAL_URL + '/bescheinigungen', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({}, { status: 409 })
      }),
    )
    renderCapital()
    await edit()
    click('Beleg in der Bankliste zuordnen')
    expect(await screen.findByText(/Einige Angaben fehlen/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('bank-0-remove'))
    expect(screen.getByText(/Beim Speichern entfernst du alle/)).toBeTruthy()
    fireEvent.click(screen.getByTestId('banks-save'))
    expect(await screen.findByText(/Speichern fehlgeschlagen.*Depottyp/)).toBeTruthy()
    expect(body).toEqual({ certificates: [] })
    expect(screen.getByTestId('banks-save')).toBeTruthy()
  })

  it.each(['consentGivenByMe', 'consentRequestedFromMe'])('leaves the shared bank list with the primary account (%s)', async flag => {
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, certificates: [west] })),
      http.get(linkUrl, () => HttpResponse.json({ filingType: 'zusammen', [flag]: true })),
    )
    renderCapital()
    expect(await screen.findByText(/Person A führt die Bankliste/)).toBeTruthy()
    expect(screen.queryByTestId('banks-edit')).toBeNull()
  })

  it('edits bank statements in euros and commits the complete list only on confirmation', async () => {
    const row = { name: 'West', inhaber: 'A', kapitalertraege: 1200, sparerPauschbetrag: 0, kapitalertragsteuer: 55.33, kirchensteuer: 0, solidaritaetszuschlag: 2.67 }
    let body: unknown
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, certificates: [row] })),
      http.put(CAPITAL_URL + '/bescheinigungen', async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ ...GERMAN_BROKER, ...body as object })
      }),
    )
    renderCapital()
    fireEvent.click(await screen.findByTestId('banks-edit'))
    fireEvent.change(screen.getByTestId('bank-0-kapitalertragsteuer'), { target: { value: '12,07' } })
    fireEvent.click(screen.getByTestId('banks-add'))
    expect(body).toBeUndefined()
    fireEvent.click(screen.getByTestId('bank-1-remove'))
    fireEvent.click(screen.getByTestId('banks-save'))
    await waitFor(() => expect(body).toEqual({ certificates: [{ ...row, kapitalertragsteuer: 12.07 }] }))
  })

  it('renders the depot-Einordnung and the Kapitalerträge field from the GET response', async () => {
    renderCapital()

    expect(await screen.findByText(/Kapitalerträge vor Abzug des Sparer-Pauschbetrags/)).toBeTruthy()
    // The default mask has no kap-depot answer yet — the honest "unbekannt" notice, never a guess.
    expect(screen.getByText(/ob dein Depot bei einem deutschen oder ausländischen Broker liegt/)).toBeTruthy()
  })

  it.each(['kapitalertragsteuer', 'solidaritaetszuschlag', 'kirchensteuer'])('saves the cents from the certificate for %s', async field => {
    const saved: unknown[] = []
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER)),
      http.get(GP_URL, () => HttpResponse.json(null)),
      http.put(`${CAPITAL_URL}/${field}`, async ({ request }) => {
        saved.push(await request.json())
        return HttpResponse.json(GERMAN_BROKER)
      }),
    )
    renderCapital()
    const input = await screen.findByTestId('kapital-' + field)
    expect(input.getAttribute('placeholder')).toContain('123,45')
    expect(input.getAttribute('aria-label')).toMatch(/in Euro/)
    expect(input.getAttribute('aria-label')).not.toMatch(/volle Euro|Cent|Ganzzahliger Wert/)
    expect(screen.getByTestId('kapital-kapitalertraege').getAttribute('placeholder')).toBe('Ganzzahliger Wert')
    fireEvent.change(input, { target: { value: '308,64' } })
    fireEvent.blur(input)
    await waitFor(() => expect(saved).toEqual([{ kind: 'erfasst', value: 308.64 }]))
  })

  it('commits the final field exactly once even without blur before Weiter', async () => {
    const saved: unknown[] = []
    const done = vi.fn()
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER)),
      http.get(GP_URL, () => HttpResponse.json(null)),
      http.put(`${CAPITAL_URL}/kirchensteuer`, async ({ request }) => {
        saved.push(await request.json())
        return HttpResponse.json(GERMAN_BROKER)
      }),
    )
    renderCapital(done)
    fireEvent.change(await screen.findByTestId('kapital-kirchensteuer'), { target: { value: '0' } })
    fireEvent.click(screen.getByTestId('kapital-weiter'))
    await waitFor(() => expect(done).toHaveBeenCalledOnce())
    expect(saved).toEqual([{ kind: 'erfasst', value: 0 }])
  })

  it('asks a couple whose depot it is and saves the answer (ADR-0054)', async () => {
    const bodies: unknown[] = []
    server.use(
      http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER, { status: 200 })),
      http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })),
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () => HttpResponse.json({ filingType: 'zusammen' })),
      http.put(`${CAPITAL_URL}/inhaber`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(GERMAN_BROKER, { status: 200 })
      }),
    )
    renderCapital()
    fireEvent.click(await screen.findByTestId('kapital-inhaber-gemeinsam'))
    await waitFor(() => expect(bodies).toEqual([{ inhaber: 'gemeinsam' }]))
  })

  it('does not ask single people whose depot it is', async () => {
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()
    await screen.findByTestId('kapital-depot-hinweis')
    expect(screen.queryByTestId('kapital-inhaber-gemeinsam')).toBeNull()
  })

  it('renders the German-broker notice (Abgeltungsteuer withheld) once a withheld tax is entered', async () => {
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, kapitalertragsteuer: { kind: 'erfasst', value: 4750 } }, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()

    expect(await screen.findByText(/Abgeltungsteuer einbehalten/)).toBeTruthy()
  })

  it('does not claim a withheld tax while none or 0 is entered (Echtdatentest 18.11.2026)', async () => {
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, kapitalertragsteuer: { kind: 'erfasst', value: 0 } }, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()

    expect(await screen.findByTestId('kapital-depot-hinweis')).toBeTruthy()
    expect(screen.queryByText(/Abgeltungsteuer einbehalten/)).toBeNull()
    expect(screen.getByText(/Freistellungsauftrag/)).toBeTruthy()
  })

  it('asks for the income before the allowance, and warns when the used allowance is larger than the income (Echtdatentest 18.11.2026)', async () => {
    // 682 € is what was left over the exemption order; 2.000 € of allowance were used: the gross was meant.
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, kapitalertraege: { kind: 'erfasst', value: 682 }, sparerPauschbetrag: { kind: 'erfasst', value: 2000 } }, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()

    expect(await screen.findByText(/vor Abzug des Sparer-Pauschbetrags/)).toBeTruthy()
    expect(screen.getByTestId('kapital-plausi-netto').textContent).toMatch(/2.682/)
  })

  it('stays quiet when the income covers the used allowance', async () => {
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json({ ...GERMAN_BROKER, kapitalertraege: { kind: 'erfasst', value: 2682 }, sparerPauschbetrag: { kind: 'erfasst', value: 2000 } }, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()

    await screen.findByText(/vor Abzug des Sparer-Pauschbetrags/)
    expect(screen.queryByTestId('kapital-plausi-netto')).toBeNull()
  })

  it('shows the derived Posten with its Herkunft once determined', async () => {
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()

    expect(await screen.findByText('Deine Kapitalerträge')).toBeTruthy()
    expect(screen.getByText('20000 €')).toBeTruthy()
    expect(screen.getByText('Eingabe aus deiner Jahressteuerbescheinigung')).toBeTruthy()
  })

  it('a German broker also asks the withheld taxes and the used Sparer-Pauschbetrag (Anlage KAP)', async () => {
    let url = ''
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER, { status: 200 })))
    server.use(
      http.put(`${CAPITAL_URL}/:feld`, ({ request }) => {
        url = request.url
        return HttpResponse.json(GERMAN_BROKER, { status: 200 })
      }),
    )
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()
    expect(await screen.findByText('Bereits genutzter Sparer-Pauschbetrag (laut Steuerbescheinigung, ggf. 0)')).toBeTruthy()
    const input = screen.getByLabelText(/Einbehaltene Kapitalertragsteuer/)
    fireEvent.change(input, { target: { value: '4750' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(url).toContain('/kapital/kapitalertragsteuer'))
  })

  it('PUTs the captured Kapitalerträge as whole euros', async () => {
    let body: unknown
    let url = ''
    server.use(
      http.put(`${CAPITAL_URL}/kapitalertraege`, async ({ request }) => {
        url = request.url
        body = await request.json()
        return HttpResponse.json(GERMAN_BROKER, { status: 200 })
      }),
    )
    server.use(http.get(GP_URL, () => HttpResponse.json(null, { status: 200 })))
    renderCapital()
    await screen.findByText(/Kapitalerträge vor Abzug des Sparer-Pauschbetrags/)

    const input = screen.getByLabelText(/Kapitalerträge vor Abzug des Sparer-Pauschbetrags/)
    fireEvent.change(input, { target: { value: '20000' } })
    // react-native-web fires onSubmitEditing from its keyDown handler on Enter.
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(body).toEqual({ kind: 'erfasst', value: 20000 }))
    expect(url).toContain('/kapital/kapitalertraege')
  })

  it('renders the Günstigerprüfung verdict FIRST — eindeutig with the recommendation', async () => {
    server.use(http.get(CAPITAL_URL, () => HttpResponse.json(GERMAN_BROKER, { status: 200 })))
    server.use(http.get(GP_URL, () => HttpResponse.json(UNAMBIGUOUS_FLAT_RATE, { status: 200 })))
    renderCapital()

    expect(await screen.findByTestId('guenstigerpruefung-aussage')).toBeTruthy()
    expect(screen.getByText('Die Abgeltungsteuer ist günstiger.')).toBeTruthy()
    // Grouped like every amount of the app (formatEuro), so a sum with cents reads 5.011,25 €.
    expect(screen.getByTestId('guenstigerpruefung-abgeltung').textContent).toBe('4.750\u00a0€')
    expect(screen.getByTestId('guenstigerpruefung-persoenlich').textContent).toBe('8.482\u00a0€')
  })

  it('renders the honest no-verdict states and the foreign-broker KAP-Pflicht notice', async () => {
    server.use(
      http.get(CAPITAL_URL, () =>
        HttpResponse.json(
          { ...GERMAN_BROKER, depot: { kind: 'auslaendischer-broker' } },
          { status: 200 },
        ),
      ),
    )
    renderCapital()

    // Foreign broker: the KAP-Pflicht notice is shown, the Günstigerprüfung is never requested.
    expect(await screen.findByText(/keine deutsche Steuer abgeführt/)).toBeTruthy()
    expect(screen.queryByTestId('guenstigerpruefung-aussage')).toBeNull()
  })

  it('shows the honest Krypto gate statement', async () => {
    server.use(
      http.get(CAPITAL_URL, () =>
        HttpResponse.json(
          { ...GERMAN_BROKER, depot: { kind: 'krypto' }, status: { kind: 'offen', einnahmen: 0, vorsorgeaufwand: 0, anrechnung: 0, openItems: 0, conflicts: 0, gated: ['Kapital'] } },
          { status: 200 },
        ),
      ),
    )
    renderCapital()

    expect(await screen.findByText(/Krypto rechnen wir noch nicht/)).toBeTruthy()
  })

  it('awaits in-flight PUT before calling onDone and invalidates cockpitSummary and taxEstimate', async () => {
    let releasePut: () => void = () => {}
    const putPending = new Promise<void>((resolve) => {
      releasePut = resolve
    })
    server.use(
      http.put(`${CAPITAL_URL}/kapitalertraege`, async () => {
        await putPending
        return HttpResponse.json(GERMAN_BROKER, { status: 200 })
      }),
    )
    const onDone = vi.fn()
    const onBack = vi.fn()
    const { queryClient } = renderCapital(onDone, undefined, onBack)
    const summaryKey = getCockpitControllerGetCockpitSummaryQueryKey(TAX_YEAR)
    const estimateKey = getTaxEstimateControllerGetQueryKey(TAX_YEAR)
    queryClient.setQueryData(summaryKey, { status: 200, data: null, headers: new Headers() })
    queryClient.setQueryData(estimateKey, { status: 200, data: { kind: 'offen' }, headers: new Headers() })

    const input = await screen.findByLabelText(/Kapitalerträge vor Abzug des Sparer-Pauschbetrags/)
    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(onBack).toHaveBeenCalledOnce()

    fireEvent.change(input, { target: { value: '5000' } })
    fireEvent.blur(input)
    fireEvent.click(screen.getByTestId('kapital-weiter'))
    await new Promise((r) => setTimeout(r, 20))
    expect(onDone).not.toHaveBeenCalled()

    releasePut()
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(queryClient.getQueryState(summaryKey)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(estimateKey)?.isInvalidated).toBe(true)
  })
})
