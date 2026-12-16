// KatalogScreen (REQ-017) — the on-demand catalogue walked by the same engine as the
// Minimal-Gate: renders the first Lebenslage question from GET ?eintrag=lebenslagen, posts the
// answer, and advances to the amount follow-up (a numeric input, never free text).
import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { getInterviewControllerGetInterviewQueryKey } from '@steuereule/api-client'
import { CatalogScreen } from './CatalogScreen'
import { server } from '../../../test/test-msw-server'
import { makeTestQueryClient, renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026

function renderCatalog(
  entry: 'lebenslagen' | 'einkuenfte' | 'sonderausgaben' | 'alleinerziehend' | 'steuerklassen',
  opts: { onDone?: () => void; onBack?: () => void; revisit?: boolean; queryClient?: QueryClient } = {},
) {
  const queryClient = opts.queryClient ?? makeTestQueryClient()
  return renderWithQuery(
    <CatalogScreen
      entry={entry}
      taxYear={TAX_YEAR}
      onDone={opts.onDone ?? (() => {})}
      {...(opts.onBack ? { onBack: opts.onBack } : {})}
      {...(opts.revisit !== undefined ? { revisit: opts.revisit } : {})}
    />,
    { client: queryClient },
  )
}

/** Puts the catalog on the rent follow-up (dhf answered "Ja") and records every answer POSTed from there. */
function recordAnswersToRentQuestion() {
  const bodies: unknown[] = []
  server.use(
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
      HttpResponse.json({ answers: { dhf: 'Ja' }, nextStep: { kind: 'question', id: 'dhf-miete' }, openItems: 4 }, { status: 200 }),
    ),
    http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, async ({ request }) => {
      bodies.push(await request.json())
      return HttpResponse.json({ nextStep: { kind: 'question', id: 'umzug' }, openItems: 3 }, { status: 200 })
    }),
  )
  return bodies
}

describe('KatalogScreen', () => {
  it('renders the first Lebenslage question from GET ?eintrag=lebenslagen', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, ({ request }) => {
        const url = new URL(request.url)
        return url.searchParams.get('eintrag') === 'lebenslagen'
          ? HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'dhf' }, openItems: 5 }, { status: 200 })
          : HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'job' }, openItems: 3 }, { status: 200 })
      }),
    )
    renderCatalog('lebenslagen')

    expect(await screen.findByText('Hast du eine doppelte Haushaltsführung?')).toBeTruthy()
    expect(screen.getByTestId('katalog-status-dhf').textContent).toContain('Noch offen')
    expect(screen.getByText('Ja')).toBeTruthy()
    expect(screen.getByText('Nein')).toBeTruthy()
  })

  it('advances to the integer follow-up after answering "Ja" (a numeric input, never free text)', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'dhf' }, openItems: 5 }, { status: 200 }),
      ),
      http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, () =>
        HttpResponse.json({ nextStep: { kind: 'question', id: 'dhf-miete' }, openItems: 4 }, { status: 200 }),
      ),
    )
    renderCatalog('lebenslagen')
    fireEvent.click(await screen.findByText('Ja'))

    expect(await screen.findByText('Monatliche Miete am Arbeitsort')).toBeTruthy()
    expect(screen.getByLabelText('Monatliche Miete am Arbeitsort (Ganzzahlige Euro)')).toBeTruthy()
  })

  it('submits an amount with a visible "Weiter" button, not only with Enter', async () => {
    const bodies = recordAnswersToRentQuestion()
    renderCatalog('lebenslagen')
    const rent = await screen.findByLabelText('Monatliche Miete am Arbeitsort (Ganzzahlige Euro)')

    fireEvent.change(rent, { target: { value: '650' } })
    fireEvent.click(screen.getByText('Weiter'))

    await waitFor(() => expect(bodies).toEqual([{ questionId: 'dhf-miete', value: '650' }]))
  })

  it('saves a typed amount when the field is left — closing the sheet must not lose it (#443 AC 7)', async () => {
    const bodies = recordAnswersToRentQuestion()
    renderCatalog('lebenslagen')
    const rent = await screen.findByLabelText('Monatliche Miete am Arbeitsort (Ganzzahlige Euro)')

    fireEvent.change(rent, { target: { value: '650' } })
    fireEvent.blur(rent)
    fireEvent.blur(rent)

    // Sent once, even when the field loses the focus twice.
    await waitFor(() => expect(bodies).toEqual([{ questionId: 'dhf-miete', value: '650' }]))
  })

  it('an empty field left without typing sends nothing', async () => {
    const bodies = recordAnswersToRentQuestion()
    renderCatalog('lebenslagen')
    const rent = await screen.findByLabelText('Monatliche Miete am Arbeitsort (Ganzzahlige Euro)')
    fireEvent.blur(rent)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(bodies).toEqual([])
  })

  it('renders the first Sonderausgabe question for eintrag=sonderausgaben', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'spenden' }, openItems: 3 }, { status: 200 }),
      ),
    )
    renderCatalog('sonderausgaben')

    expect(await screen.findByText('Hast du gespendet?')).toBeTruthy()
  })

  it('skips questions answered on an earlier visit, even when an older empty state is still cached', async () => {
    const queryClient = makeTestQueryClient()
    queryClient.setQueryData(getInterviewControllerGetInterviewQueryKey(TAX_YEAR, { eintrag: 'lebenslagen' }), {
      data: { answers: {}, nextStep: { kind: 'question', id: 'dhf' }, openItems: 5 },
      status: 200,
      headers: new Headers(),
    })
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json(
          { answers: { dhf: 'Nein', umzug: 'Nein', abfindung: 'Nein', lohnersatz: 'Nein', nebenjob: 'Nein' }, nextStep: { kind: 'done' }, openItems: 0 },
          { status: 200 },
        ),
      ),
    )
    const onDone = vi.fn()

    renderCatalog('lebenslagen', { onDone, queryClient })

    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(screen.queryByText('Hast du eine doppelte Haushaltsführung?')).toBeNull()
  })

  it('steps back within the catalogue question-by-question before calling onBack', async () => {
    const onBack = vi.fn()
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'dhf' }, openItems: 5 }, { status: 200 }),
      ),
      http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, () =>
        HttpResponse.json({ nextStep: { kind: 'question', id: 'dhf-miete' }, openItems: 4 }, { status: 200 }),
      ),
    )
    renderCatalog('lebenslagen', { onBack })

    fireEvent.click(await screen.findByText('Ja'))
    expect(await screen.findByText('Monatliche Miete am Arbeitsort')).toBeTruthy()

    // First Back click returns to the previous question in the catalogue, NOT exiting immediately.
    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(await screen.findByText('Hast du eine doppelte Haushaltsführung?')).toBeTruthy()
    expect(onBack).not.toHaveBeenCalled()

    // Second Back click on the first question delegates to onBack.
    fireEvent.click(screen.getByLabelText('Zurück'))
    expect(onBack).toHaveBeenCalledOnce()
  })

  it('shows the saved income selection when only the depot detail is still open', async () => {
    server.use(http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () => HttpResponse.json({
      answers: { einkuenfte: 'Beides' }, nextStep: { kind: 'question', id: 'kap-depot' }, openItems: 2,
    })))
    renderCatalog('einkuenfte')
    const edit = await screen.findByText(/Kapitalerträge.*Vermietung.*ändern/)
    fireEvent.click(edit)
    expect(await screen.findByTestId('katalog-option-einkuenfte-Beides')).toBeTruthy()
  })

  it('reopens on the last question instead of immediately firing onDone when revisited via Back (revisit=true)', async () => {
    const onDone = vi.fn()
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json(
          { answers: { dhf: 'Nein', umzug: 'Nein', abfindung: 'Nein', lohnersatz: 'Nein', nebenjob: 'Nein' }, nextStep: { kind: 'done' }, openItems: 0 },
          { status: 200 },
        ),
      ),
    )

    renderCatalog('lebenslagen', { onDone, revisit: true })

    expect(await screen.findByTestId('katalog-option-nebenjob-Minijob')).toBeTruthy()
    expect(screen.getByTestId('katalog-status-nebenjob').textContent).toContain('Trifft nicht zu')
    expect(onDone).not.toHaveBeenCalled()
  })

  // #651: the tax classes change with the year (a new job, a change at the Finanzamt); revisited, the one question
  // opens again with the stored answer replaceable.
  it('reopens the answered tax class question when revisited, and saves the new combination', async () => {
    const onDone = vi.fn()
    const bodies: unknown[] = []
    const couple = { job: 'Angestellt', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', steuerklassen: 'III/V' }
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () => HttpResponse.json({ answers: couple, nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })),
      http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })
      }),
    )
    renderCatalog('steuerklassen', { onDone, revisit: true })

    fireEvent.click(await screen.findByTestId('katalog-option-steuerklassen-V/III'))
    await waitFor(() => expect(bodies).toEqual([{ questionId: 'steuerklassen', value: 'V/III' }]))
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
  })

  it('offers "Betrag später eintragen" on LATER_ALLOWED_STEPS, posts "spaeter", and advances to next step', async () => {
    const bodies = recordAnswersToRentQuestion()
    renderCatalog('lebenslagen')

    fireEvent.click(await screen.findByTestId('katalog-later-dhf-miete'))

    await waitFor(() => expect(bodies).toEqual([{ questionId: 'dhf-miete', value: 'spaeter' }]))
    expect(await screen.findByTestId('katalog-option-umzug-Ja')).toBeTruthy()
  })

  it('does not show "Betrag später eintragen" on forbidden integer steps like abfindung-betrag', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json(
          { answers: { dhf: 'Nein', umzug: 'Nein', abfindung: 'Ja' }, nextStep: { kind: 'question', id: 'abfindung-betrag' }, openItems: 2 },
          { status: 200 },
        ),
      ),
    )
    renderCatalog('lebenslagen')

    await screen.findByTestId('katalog-input-abfindung-betrag')
    expect(screen.queryByTestId('katalog-later-abfindung-betrag')).toBeNull()
  })

  it('revisit=true jumps to the AMOUNT_LATER step while preserving unrelated answers, and replacing with a number completes', async () => {
    const bodies: unknown[] = []
    const onDone = vi.fn()
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json(
          {
            answers: { dhf: 'Ja', 'dhf-miete': 'spaeter', umzug: 'Nein', abfindung: 'Nein', lohnersatz: 'Nein', nebenjob: 'Nein' },
            nextStep: { kind: 'done' },
            openItems: 0,
          },
          { status: 200 },
        ),
      ),
      http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })
      }),
    )

    renderCatalog('lebenslagen', { onDone, revisit: true })

    const input = await screen.findByTestId('katalog-input-dhf-miete')
    expect(screen.getByTestId('katalog-status-dhf-miete').textContent).toContain('Zurückgestellt')
    expect(onDone).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '1500' } })
    fireEvent.click(screen.getByTestId('katalog-submit-dhf-miete'))

    await waitFor(() => expect(bodies).toEqual([{ questionId: 'dhf-miete', value: '1500' }]))
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
  })
})

describe('„Wie 2025 übernehmen“ for Spenden (#452 slice 4, AC 7)', () => {
  it('offers last year’s amount, fills the field only on a click, marks it and saves only on „Weiter“', async () => {
    const posted: unknown[] = []
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () => HttpResponse.json({ answers: { spenden: 'Ja' }, nextStep: { kind: 'question', id: 'spenden-betrag' }, openItems: 1 })),
      http.get(`*/v1/steuerjahre/${TAX_YEAR - 1}/interview`, () => HttpResponse.json({ answers: { spenden: 'Ja', 'spenden-betrag': '300' }, nextStep: { kind: 'done' }, openItems: 0 })),
      http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, async ({ request }) => {
        posted.push(await request.json())
        return HttpResponse.json({ answers: {}, nextStep: { kind: 'done' }, openItems: 0 })
      }),
    )
    renderCatalog('sonderausgaben')
    const offer = await screen.findByTestId('wie-vorjahr-spenden-betrag')
    expect(offer.textContent).toContain('2025')
    expect(offer.textContent).toContain('300')
    expect((screen.getByTestId('katalog-input-spenden-betrag') as HTMLInputElement).value).toBe('')

    fireEvent.click(offer)
    expect((screen.getByTestId('katalog-input-spenden-betrag') as HTMLInputElement).value).toBe('300')
    expect(screen.getByTestId('wie-vorjahr-markiert-spenden-betrag').textContent).toContain('aus 2025')
    expect(posted).toEqual([])

    fireEvent.click(screen.getByTestId('katalog-submit-spenden-betrag'))
    await waitFor(() => expect(posted).toEqual([{ questionId: 'spenden-betrag', value: '300' }]))
  })

  it('offers nothing when last year had no amount', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () => HttpResponse.json({ answers: { spenden: 'Ja' }, nextStep: { kind: 'question', id: 'spenden-betrag' }, openItems: 1 })),
      http.get(`*/v1/steuerjahre/${TAX_YEAR - 1}/interview`, () => HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'spenden' }, openItems: 0 })),
    )
    renderCatalog('sonderausgaben')
    await screen.findByTestId('katalog-input-spenden-betrag')
    expect(screen.queryByTestId('wie-vorjahr-spenden-betrag')).toBeNull()
  })
})

describe('KatalogScreen — whose answers, in a joint return (ADR-0088)', () => {
  it('lets the user answer Sonderausgaben for Person B, read and written with ?person=B', async () => {
    const seen: string[] = []
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () =>
        HttpResponse.json({ filingType: 'zusammen', personBUserId: 'b', personBHasOwnAccount: false, personB: { firstName: 'Nora' } }, { status: 200 }),
      ),
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, ({ request }) => {
        seen.push(`get ${new URL(request.url).searchParams.get('person') ?? 'A'}`)
        return HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'spenden' }, openItems: 3 }, { status: 200 })
      }),
      http.post(`*/v1/steuerjahre/${TAX_YEAR}/interview/antworten`, ({ request }) => {
        seen.push(`post ${new URL(request.url).searchParams.get('person') ?? 'A'}`)
        return HttpResponse.json({ nextStep: { kind: 'question', id: 'kv-pv' }, openItems: 2 }, { status: 200 })
      }),
    )
    renderCatalog('sonderausgaben')

    fireEvent.click(await screen.findByTestId('katalog-fuer-b'))
    expect(screen.getByTestId('katalog-fuer-b').textContent).toContain('Nora')
    // UX review H7: the question says whose answers these are, and that donations count for both.
    expect((await screen.findByTestId('katalog-fuer-partner')).textContent).toContain('Gefragt für Nora')
    expect(screen.getByTestId('katalog-gemeinsam-spenden')).toBeTruthy()
    fireEvent.click(await screen.findByTestId('katalog-option-spenden-Nein'))
    await waitFor(() => expect(seen).toContain('post B'))
    expect(seen).toContain('get B')
    expect(seen.filter((s) => s.startsWith('post')).every((s) => s === 'post B')).toBe(true)
  })

  it('shows no choice for a single person', async () => {
    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () => HttpResponse.json({ filingType: 'keine', personB: null }, { status: 200 })),
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
        HttpResponse.json({ answers: {}, nextStep: { kind: 'question', id: 'spenden' }, openItems: 3 }, { status: 200 }),
      ),
    )
    renderCatalog('sonderausgaben')
    await screen.findByTestId('katalog-option-spenden-Nein')
    expect(screen.queryByTestId('katalog-fuer-wen')).toBeNull()
  })
})
