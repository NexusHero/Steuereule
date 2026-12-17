// Vermietung-Screen (REQ-026, ticket 10.6) — renders the Einordnung (server-derived), the
// objects with their four honest fields and derived facts (Miete, Werbungskosten, AfA with its
// § 7 Abs. 4 Herkunft), POSTs new objects and PUTs whole euros. The Verkauf/möbliert gate is
// named honestly (ADR-033). The client stays dumb: every number comes from the server.
import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { getCockpitControllerGetCockpitSummaryQueryKey, getTaxEstimateControllerGetQueryKey, type RentalResponseDto } from '@steuereule/api-client'
import { RentalScreen } from './RentalScreen'
import { server } from '../../../test/test-msw-server'
import { confirmAction } from '../../../test/test-confirm'
import { makeTestQueryClient, renderWithQuery } from '../../../test/test-render'

/** Types a value and leaves the field — the way the mask saves (WEB-39). */
function commit(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

const TAX_YEAR = 2026
const RENTAL_URL = `*/v1/steuerjahre/${TAX_YEAR}/vermietung`

const FULL_PROPERTY: RentalResponseDto = {
  classification: { kind: 'einfach' },
  properties: [
    {
      id: 'obj-1',
      mieteinnahmen: { kind: 'erfasst', value: 12000 },
      anschaffungskosten: { kind: 'erfasst', value: 200000 },
      baujahr: { kind: 'erfasst', value: 1990 },
      werbungskosten: { kind: 'erfasst', value: 1500 },
      strasse: null,
      hausnummer: null,
      plz: null,
      city: null,
      livingArea: null,
      depreciationAsLastYear: null,
      umlagen: null,
      schuldzinsen: null,
      einheiten: null,
      anteilA: null,
      propertyKey: 'obj-1',
      anschaffungsdatum: null,
      erhaltungsaufwand: [],
      facts: {
        einnahmen: 12000,
        werbungskosten: 1500,
        depreciation: { amount: 4000, provenance: '§ 7 Abs. 4 Satz 1 EStG — lineare AfA 2 % bei Baujahr 1990' },
        openItems: 0,
      },
    },
  ],
  status: { kind: 'bestimmt', einnahmen: 12000, vorsorgeaufwand: 0, anrechnung: 0, werbungskosten: 1500, depreciation: 4000, openItems: 0, conflicts: 0 },
}

function renderRental(onDone: () => void = () => {}, queryClient = makeTestQueryClient(), onBack?: () => void) {
  return {
    queryClient,
    ...renderWithQuery(<RentalScreen taxYear={TAX_YEAR} onDone={onDone} {...(onBack ? { onBack } : {})} />, { client: queryClient }),
  }
}

describe('VermietungScreen', () => {
  it('renders the empty state with the honest "unbekannt" Einordnung and the add CTA', async () => {
    renderRental()

    expect(await screen.findByText(/ob du vermietest/)).toBeTruthy()
    expect(screen.getByTestId('objekt-hinzufuegen')).toBeTruthy()
  })

  it('renders the object\'s fields and its derived facts with the § 7 Abs. 4 Herkunft', async () => {
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    renderRental()

    expect(await screen.findByText('Objekt 1')).toBeTruthy()
    expect(screen.getByText('Mieteinnahmen (Jahreskaltmiete)')).toBeTruthy()
    // The per-object facts AND the total use the same label — both must render.
    expect(screen.getAllByText('Mieteinnahmen: 12.000 €').length).toBe(2)
    expect(screen.getAllByText('Werbungskosten: 1.500 €').length).toBe(2)
    expect(screen.getAllByText('Lineare AfA: 4.000 €').length).toBe(2)
    expect(screen.getByText('§ 7 Abs. 4 Satz 1 EStG — lineare AfA 2 % bei Baujahr 1990')).toBeTruthy()
  })

  it('POSTs a new object when "Weiteres Objekt hinzufügen" is tapped', async () => {
    let postUrl = ''
    server.use(
      http.post(`${RENTAL_URL}/objekte`, ({ request }) => {
        postUrl = request.url
        return HttpResponse.json(FULL_PROPERTY, { status: 201 })
      }),
    )
    renderRental()
    await screen.findByTestId('objekt-hinzufuegen')

    fireEvent.click(screen.getByTestId('objekt-hinzufuegen'))

    await waitFor(() => expect(postUrl).toContain('/vermietung/objekte'))
  })

  it('PUTs the captured Mieteinnahmen as whole euros', async () => {
    let body: unknown
    let url = ''
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/:feld`, async ({ request }) => {
        url = request.url
        body = await request.json()
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    const input = await screen.findByLabelText(/Mieteinnahmen \(Jahreskaltmiete\)/)
    fireEvent.change(input, { target: { value: '13500' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(body).toEqual({ kind: 'erfasst', value: 13500 }))
    expect(url).toContain('/vermietung/objekte/obj-1/mieteinnahmen')
  })

  it('asks whether the AfA is unchanged from last year (Anlage V Zeile 33) and saves it with the object', async () => {
    let body: unknown
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    fireEvent.click(await screen.findByTestId('vermietung-afa-wie-vorjahr-ja'))
    await waitFor(() => expect(body).toEqual({ depreciationAsLastYear: true }))
  })

  it('collects a documented amount separately from the changed-AfA choice', async () => {
    const changed = { ...FULL_PROPERTY, properties: FULL_PROPERTY.properties.map(p => ({ ...p, depreciationAsLastYear: false })) }
    const writes: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(changed)),
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        writes.push(await request.json())
        return HttpResponse.json(changed)
      }))
    renderRental()
    fireEvent.change(await screen.findByTestId('vermietung-0-afa-beleg'), { target: { value: '2250' } })
    fireEvent.click(screen.getByTestId('vermietung-weiter'))
    await waitFor(() => expect(writes).toEqual([{ depreciationStatement: '2250' }]))
  })

  it('saves Umlagen and Schuldzinsen with the object, and asks the share only in a joint return', async () => {
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    // WEB-39: a field is saved once it is left, not on every keystroke; German thousands are read (4.200).
    commit(await screen.findByLabelText('Umlagen / Nebenkosten, die die Mieter gezahlt haben (€ im Jahr)'), '4.200')
    commit(screen.getByLabelText('Schuldzinsen für das Objekt, ohne Tilgung (€ im Jahr)'), '6100')
    await waitFor(() => expect(bodies).toEqual([{ umlagen: '4200' }, { schuldzinsen: '6100' }]))
    expect(screen.queryByLabelText('Dein Anteil am Objekt in % (der Rest gehört deinem Partner)')).toBeNull()
  })

  it('saves the day of purchase with the object (ADR-0099 §8, 15 % window)', async () => {
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    fireEvent.change(await screen.findByTestId('vermietung-0-anschaffungsdatum'), { target: { value: '01.04.2024' } })
    await waitFor(() => expect(bodies).toEqual([{ anschaffungsdatum: '2024-04-01' }]))
  })

  it('keeps a list of repairs with an amount and an optional date, and sends the whole list (ADR-0099 §8)', async () => {
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json({ ...FULL_PROPERTY, properties: [{ ...FULL_PROPERTY.properties[0]!, erhaltungsaufwand: [{ betrag: 800, datum: null }] }] }, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    expect(((await screen.findByTestId('vermietung-0-erhaltung-0-betrag')) as HTMLInputElement).value).toBe('800')
    fireEvent.click(screen.getByTestId('vermietung-0-erhaltung-hinzufuegen'))
    const amount = await screen.findByTestId('vermietung-0-erhaltung-1-betrag')
    fireEvent.change(amount, { target: { value: '12.300' } })
    fireEvent.blur(amount)
    await waitFor(() => expect(bodies).toEqual([{ erhaltungsaufwand: [{ betrag: 800, datum: null }, { betrag: 12300, datum: null }] }]))
    fireEvent.change(screen.getByTestId('vermietung-0-erhaltung-1-datum'), { target: { value: '15.05.2026' } })
    await waitFor(() => expect(bodies.at(-1)).toEqual({ erhaltungsaufwand: [{ betrag: 800, datum: null }, { betrag: 12300, datum: '2026-05-15' }] }))
    fireEvent.click(screen.getByRole('button', { name: 'Rechnung 1 entfernen' }))
    confirmAction('rentalRemoveRepair')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ erhaltungsaufwand: [{ betrag: 12300, datum: '2026-05-15' }] }))
  })

  it('sends the removal of a repair that was added a moment ago, before the server’s answer is on screen', async () => {
    // The list on screen stays the old one: the save of the new repair is on its way, its refetch has not landed.
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    fireEvent.click(await screen.findByTestId('vermietung-0-erhaltung-hinzufuegen'))
    const amount = await screen.findByTestId('vermietung-0-erhaltung-0-betrag')
    fireEvent.change(amount, { target: { value: '12300' } })
    fireEvent.blur(amount)
    await waitFor(() => expect(bodies).toEqual([{ erhaltungsaufwand: [{ betrag: 12300, datum: null }] }]))
    fireEvent.click(screen.getByRole('button', { name: 'Rechnung 1 entfernen' }))
    confirmAction('rentalRemoveRepair')
    // Empty again is what the stale list shows too; it must be sent all the same, or the server keeps the repair.
    await waitFor(() => expect(bodies).toEqual([{ erhaltungsaufwand: [{ betrag: 12300, datum: null }] }, { erhaltungsaufwand: [] }]))
  })

  it('sends a purchase date changed back to the stored one while the first change is on its way', async () => {
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    const date = await screen.findByTestId('vermietung-0-anschaffungsdatum')
    fireEvent.change(date, { target: { value: '01.04.2024' } })
    await waitFor(() => expect(bodies).toEqual([{ anschaffungsdatum: '2024-04-01' }]))
    fireEvent.change(date, { target: { value: '' } })
    fireEvent.blur(date)
    await waitFor(() => expect(bodies).toEqual([{ anschaffungsdatum: '2024-04-01' }, { anschaffungsdatum: null }]))
  })

  it('fills the empty Ort of the property from a one-place postal code (#451 slice 3)', async () => {
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    renderRental()
    commit(await screen.findByTestId('vermietung-0-plz'), '01067')
    await waitFor(() => expect(bodies).toContainEqual({ plz: '01067', city: 'Dresden' }))
  })

  it('fills the whole property address from one picked suggestion (ADR-0065)', async () => {
    const bodies: unknown[] = []
    server.use(http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })))
    server.use(
      http.put(`${RENTAL_URL}/objekte/:objektId/adresse`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
      http.post('*/v1/adressen/suche', () =>
        HttpResponse.json({ available: true, houseNumber: '12a', hits: [{ street: 'Hauptstraße', postalCode: '50667', city: 'Köln', state: 'NW' }] }),
      ),
    )
    renderRental()
    fireEvent.change(await screen.findByTestId('vermietung-0-adresssuche'), { target: { value: 'Hauptstr. 12a Köln' } })
    fireEvent.click(await screen.findByTestId('vermietung-0-adresssuche-treffer-0'))
    await waitFor(() => expect(bodies).toContainEqual({ strasse: 'Hauptstraße', hausnummer: '12a', plz: '50667', city: 'Köln' }))
  })

  it('names the Verkauf/möbliert gate honestly and hides the add CTA', async () => {
    server.use(
      http.get(RENTAL_URL, () =>
        HttpResponse.json(
          {
            ...FULL_PROPERTY,
            classification: { kind: 'verkauf-oder-moebliert' },
            properties: [],
            status: { kind: 'offen', einnahmen: 0, vorsorgeaufwand: 0, anrechnung: 0, werbungskosten: 0, depreciation: 0, openItems: 0, conflicts: 0, gated: ['Vermietung'] },
          },
          { status: 200 },
        ),
      ),
    )
    renderRental()

    expect(await screen.findByText(/Verkauf oder möbliert-auf-Zeit rechnen wir noch nicht/)).toBeTruthy()
    expect(screen.queryByTestId('objekt-hinzufuegen')).toBeNull()
  })

  it('awaits in-flight PUT before calling onDone and invalidates cockpitSummary and taxEstimate', async () => {
    let releasePut: () => void = () => {}
    const putPending = new Promise<void>((resolve) => {
      releasePut = resolve
    })
    server.use(
      http.get(RENTAL_URL, () => HttpResponse.json(FULL_PROPERTY, { status: 200 })),
      http.put(`${RENTAL_URL}/objekte/:objektId/:feld`, async () => {
        await putPending
        return HttpResponse.json(FULL_PROPERTY, { status: 200 })
      }),
    )
    const onDone = vi.fn()
    const onBack = vi.fn()
    const { queryClient } = renderRental(onDone, undefined, onBack)
    const summaryKey = getCockpitControllerGetCockpitSummaryQueryKey(TAX_YEAR)
    const estimateKey = getTaxEstimateControllerGetQueryKey(TAX_YEAR)
    queryClient.setQueryData(summaryKey, { status: 200, data: null, headers: new Headers() })
    queryClient.setQueryData(estimateKey, { status: 200, data: { kind: 'offen' }, headers: new Headers() })

    const input = await screen.findByLabelText(/Mieteinnahmen \(Jahreskaltmiete\)/)
    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(onBack).toHaveBeenCalledOnce()

    fireEvent.change(input, { target: { value: '15000' } })
    fireEvent.blur(input)
    fireEvent.click(screen.getByTestId('vermietung-weiter'))
    await new Promise((r) => setTimeout(r, 20))
    expect(onDone).not.toHaveBeenCalled()

    releasePut()
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(queryClient.getQueryState(summaryKey)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(estimateKey)?.isInvalidated).toBe(true)
  })
})
