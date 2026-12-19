// The Strom screen beyond routing: the load error with a retry, the masks it frames, the way back
// and out of every page, the guest's basis, and the summary at the end with refund, taken and open steps.
import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import type { Answers } from '@steuereule/core'
import { useTaxEstimateControllerGet } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { StromScreen } from './StromScreen'
import { beginEffect, effectOf } from './stromEffects'
import type { StromStep } from '../shared/stromPlan'
import { makeTestQueryClient, renderWithQuery } from '../../../test/test-render'

const YEAR = 2025
const PENSIONER: Answers = { job: 'Rente', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }

function serve(answers: Answers) {
  server.use(
    http.get(`*/v1/steuerjahre/${YEAR}/interview`, () => HttpResponse.json({ answers, nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })),
    http.get(`*/v1/steuerjahre/${YEAR - 1}/interview`, () => HttpResponse.json({ answers: {}, nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })),
    http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () => HttpResponse.json({ kind: 'offen', missing: [] }, { status: 200 })),
    http.get(`*/v1/steuerjahre/${YEAR}/rente`, () =>
      HttpResponse.json({ kind: null, jahresbetrag: { kind: 'offen' }, rentenbeginnJahr: { kind: 'offen' }, alterBeiRentenbeginn: { kind: 'offen' }, items: [], status: { kind: 'bestimmt' } }, { status: 200 }),
    ),
  )
}

interface Handlers {
  onGo?: (step: StromStep) => void
  onExit?: () => void
  onOpenSubmission?: () => void
  onOpenIncome?: (topic: 'kapital' | 'vermietung') => void
  initialGuestTopics?: readonly ('kapital' | 'vermietung')[]
  onGuestBasisDone?: (path: string | null) => void
  onAnswerTaxClasses?: () => void
  isSignedIn?: boolean
}

/**
 * What the estimate query has loaded, shown next to the screen. It observes the same query, so it shows the
 * estimate's kind in the render in which the summary has it.
 */
function LoadedEstimate() {
  const estimate = useTaxEstimateControllerGet(YEAR).data?.data
  return estimate ? <span data-testid="schaetzung-geladen">{estimate.kind}</span> : null
}

function renderStrom(slug: string | undefined, h: Handlers = {}, beside: ReactNode = null, client = makeTestQueryClient()) {
  return renderWithQuery(
    <>
      <StromScreen
        taxYear={YEAR}
        slug={slug}
        isSignedIn={h.isSignedIn ?? true}
        onGo={h.onGo ?? (() => {})}
        onExit={h.onExit ?? (() => {})}
        onOpenSubmission={h.onOpenSubmission ?? (() => {})}
        {...(h.onOpenIncome ? { onOpenIncome: h.onOpenIncome } : {})}
        initialGuestTopics={h.initialGuestTopics ?? []}
        onGuestBasisDone={(h.onGuestBasisDone ?? (() => {})) as never}
        {...(h.onAnswerTaxClasses ? { onAnswerTaxClasses: h.onAnswerTaxClasses } : {})}
      />
      {beside}
    </>,
    { client },
  )
}

describe('StromScreen loading', () => {
  it('says honestly the interview could not be loaded and reloads on retry', async () => {
    let healthy = false
    serve(PENSIONER)
    server.use(
      http.get(`*/v1/steuerjahre/${YEAR}/interview`, () =>
        healthy ? HttpResponse.json({ answers: PENSIONER, nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 }) : HttpResponse.json(null, { status: 500 }),
      ),
    )
    renderStrom('auswahl')
    expect(await screen.findByText('Das konnte nicht geladen werden.')).toBeTruthy()
    healthy = true
    fireEvent.click(screen.getByText('Noch mal versuchen'))
    expect(await screen.findByTestId('strom-schritt-auswahl')).toBeTruthy()
  })
})

describe('StromScreen masks', () => {
  it('frames the own pension mask with the step count and a pause link, and leads on from it', async () => {
    serve(PENSIONER)
    const onGo = vi.fn()
    const onExit = vi.fn()
    renderStrom('rente', { onGo, onExit })

    expect(await screen.findByTestId('strom-schritt-rente')).toBeTruthy()
    expect(await screen.findByText('Deine Rente')).toBeTruthy()
    expect(screen.getByTestId('strom-position')).toBeTruthy()

    fireEvent.click(screen.getByTestId('strom-pause'))
    expect(onExit).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByText('Weiter'))
    await waitFor(() => expect(onGo).toHaveBeenCalled())
  })

  it('leaves the Strom from the first mask’s back button, since there is no earlier step', async () => {
    serve(PENSIONER)
    const onGo = vi.fn()
    renderStrom('rente', { onGo })
    await screen.findByText('Deine Rente')
    fireEvent.click(screen.getByLabelText('Zurück'))
    await waitFor(() => expect(onGo).toHaveBeenCalled())
    expect((onGo.mock.calls[0]![0] as StromStep).kind).toBe('basis')
  })
})

describe('StromScreen pages', () => {
  it('goes back one step from the selection page', async () => {
    serve(PENSIONER)
    const onGo = vi.fn()
    renderStrom('auswahl', { onGo })
    fireEvent.click(await screen.findByTestId('strom-zurueck'))
    expect(onGo).toHaveBeenCalledOnce()
  })

  it('opens a rental or investment form without inventing employment on a signed-in empty case', async () => {
    serve({})
    const onOpenIncome = vi.fn()
    const onGo = vi.fn()
    renderStrom('basis', { onOpenIncome, onGo })
    fireEvent.click(await screen.findByText('Kapital & Zinsen'))
    fireEvent.click(screen.getByText('Vermietete Objekte'))
    expect(onOpenIncome.mock.calls).toEqual([['kapital'], ['vermietung']])
    expect(onGo).not.toHaveBeenCalled()
  })

  it('lets a guest answer the basis and sends them to the account wall with their path', async () => {
    serve(PENSIONER)
    server.use(
      http.get(`*/v1/steuerjahre/${YEAR}/interview`, () => HttpResponse.json({ answers: PENSIONER, nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })),
      http.post(`*/v1/steuerjahre/${YEAR}/interview/antworten`, () => HttpResponse.json({ nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 })),
    )
    const onGuestBasisDone = vi.fn()
    const onGo = vi.fn()
    renderStrom('basis', { isSignedIn: false, onGuestBasisDone, onGo })
    fireEvent.click(await screen.findByTestId('strom-weiter'))
    await waitFor(() => expect(onGuestBasisDone).toHaveBeenCalledWith('rente'))
    expect(onGo).not.toHaveBeenCalled()
  })

  it('keeps the pension path and selected additional income without posting protected amounts', async () => {
    serve(PENSIONER)
    const onGuestBasisDone = vi.fn()
    renderStrom('basis', { isSignedIn: false, onGuestBasisDone })
    fireEvent.click(await screen.findByTestId('gast-kapital'))
    fireEvent.click(screen.getByTestId('gast-vermietung'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(onGuestBasisDone).toHaveBeenCalledWith('rente', ['kapital', 'vermietung']))
  })

  it('preserves selected income when editing the guest plan and removes only what is deselected', async () => {
    serve(PENSIONER)
    const onGuestBasisDone = vi.fn()
    renderStrom('basis', { isSignedIn: false, initialGuestTopics: ['kapital', 'vermietung'], onGuestBasisDone })
    fireEvent.click(await screen.findByTestId('gast-kapital'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(onGuestBasisDone).toHaveBeenCalledWith('rente', ['vermietung']))
  })

  it('clears the previous plan when removing the last topic opens the local preview', async () => {
    serve({ ...PENSIONER, job: 'Angestellt' })
    const onGuestBasisDone = vi.fn()
    renderStrom('basis', { isSignedIn: false, initialGuestTopics: ['kapital'], onGuestBasisDone })
    fireEvent.click(await screen.findByTestId('gast-kapital'))
    fireEvent.click(screen.getByTestId('strom-weiter'))
    await waitFor(() => expect(onGuestBasisDone).toHaveBeenCalledWith(null))
  })

  it('sends a guest who opens a later address on to the beginning', async () => {
    serve(PENSIONER)
    const onGo = vi.fn()
    renderStrom('weiter', { isSignedIn: false, onGo })
    await waitFor(() => expect(onGo).toHaveBeenCalledWith({ kind: 'basis' }))
  })
})

describe('StromScreen summary', () => {
  it.each([
    ['Kapitalerträge', { 'kap-depot': 'Deutscher Broker' }],
    ['Vermietung', { 'vermietung-art': 'Einfach' }],
    ['Beides', { 'kap-depot': 'Deutscher Broker', 'vermietung-art': 'Einfach' }],
  ] as const)('does not present the choice of %s as a second financial effect', async (einkuenfte, extra) => {
    serve({ ...PENSIONER, einkuenfte, ...extra })
    renderStrom('fertig')
    await screen.findByTestId('strom-uebernommen-rente')
    expect(screen.queryByTestId('strom-uebernommen-einkuenfte')).toBeNull()
  })

  it('never restores an amount after sign-out or shows an older measurement over a new edit', () => {
    const client = makeTestQueryClient()
    beginEffect(client, YEAR, 'rente')(100, 350)
    expect(effectOf(client, YEAR, 'rente')).toBe(250)
    const late = beginEffect(client, YEAR, 'spenden')
    client.clear()
    late(100, 400)
    expect(effectOf(client, YEAR, 'rente')).toBeNull()
    expect(effectOf(client, YEAR, 'spenden')).toBeNull()
    const first = beginEffect(client, YEAR, 'rente')
    beginEffect(client, YEAR, 'rente')(500, 300)
    first(400, 420)
    expect(effectOf(client, YEAR, 'rente')).toBe(-200)
    beginEffect(client, YEAR, 'rente')(null, 100)
    expect(effectOf(client, YEAR, 'rente')).toBeNull()
  })

  it('shows the credited payment even after revisiting the same topic with zero change', async () => {
    serve({ ...PENSIONER, 'vorauszahlungen-gate': 'Ja', 'vorauszahlungen-betrag': '2000' })
    const client = makeTestQueryClient()
    beginEffect(client, YEAR, 'vorauszahlungen')(100, 100)
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () =>
      HttpResponse.json({ kind: 'spanne', result: { from: -500, to: -500 }, prepayments: 2000, missing: [] })))
    renderStrom('fertig', {}, null, client)
    const balance = await screen.findByTestId('saldo-vorauszahlungen')
    expect(balance.textContent).toContain('2.500')
    expect(balance.textContent).toContain('2.000')
    expect(screen.getByTestId('strom-fertig-erstattung').textContent).toContain('Nachzahlung500')
    expect(screen.getByTestId('strom-uebernommen-vorauszahlungen').textContent).toContain('2.000')
  })

  it('distinguishes a completed interview from a print-ready return and names the outstanding checks', async () => {
    serve(PENSIONER)
    server.use(http.get('*/v1/steuerjahre/:jahr/ausdruck/pruefung', () => HttpResponse.json({ missing: ['taggeldAnspruchB', 'arbeitswegUnvollstaendig'] })))
    renderStrom('fertig')
    const details = await screen.findByTestId('strom-druck-offen')
    expect(details.textContent).toContain('2 Angaben')
    expect(details.textContent).toContain('Krankentaggeld')
    expect(details.textContent).toContain('Fahrtage')
    expect(screen.getByTestId('strom-abgabe').textContent).toContain('Druckprüfung')
  })

  it('shows the estimated refund, what was taken over with its effect and what is still open', async () => {
    serve({ ...PENSIONER, spenden: 'Ja' })
    server.use(
      http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () =>
        HttpResponse.json({ kind: 'spanne', result: { from: 400, to: 500 }, missing: [] }, { status: 200 }),
      ),
    )
    const client = makeTestQueryClient()
    beginEffect(client, YEAR, 'rente')(100, 350)
    const onGo = vi.fn()
    const onExit = vi.fn()
    const onOpenSubmission = vi.fn()
    renderStrom('fertig', { onGo, onExit, onOpenSubmission }, null, client)

    const hero = await screen.findByTestId('strom-fertig-erstattung')
    await waitFor(() => expect(hero.textContent).toBe('Voraussichtliche Erstattung400–500\u00a0€'))
    expect(screen.getByTestId('strom-uebernommen-rente').textContent).toContain('+')

    fireEvent.click(screen.getByTestId('strom-abgabe'))
    expect(onOpenSubmission).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByTestId('strom-cockpit'))
    expect(onExit).toHaveBeenCalledOnce()
  })

  // #651: when both spouses earn wages the tax classes decide the filing duty (§ 46 Abs. 2 Nr. 3a EStG); until they
  // are answered the summary asks for them, and leads to the question.
  it('asks a married couple who both earn wages for their tax classes, until they are answered', async () => {
    const couple: Answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt' }
    serve(couple)
    const onAnswerTaxClasses = vi.fn()
    renderStrom('fertig', { onAnswerTaxClasses })
    fireEvent.click(await screen.findByTestId('strom-steuerklassen'))
    expect(onAnswerTaxClasses).toHaveBeenCalledOnce()
  })

  it('does not ask for the tax classes once they are answered, nor of a single person', async () => {
    serve({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', steuerklassen: 'IV/IV' })
    const first = renderStrom('fertig', { onAnswerTaxClasses: () => {} })
    await screen.findByTestId('strom-abgabe')
    expect(screen.queryByTestId('strom-steuerklassen')).toBeNull()
    first.unmount()
    serve(PENSIONER)
    renderStrom('fertig', { onAnswerTaxClasses: () => {} })
    await screen.findByTestId('strom-abgabe')
    expect(screen.queryByTestId('strom-steuerklassen')).toBeNull()
  })

  it('says there is no estimate yet when none can be given, and names no figure', async () => {
    serve(PENSIONER)
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () => HttpResponse.json({ kind: 'offen', missing: ['x'] }, { status: 200 })))
    renderStrom('fertig', {}, <LoadedEstimate />)
    // The hero says the same while the estimate loads: the open estimate has to be there first.
    expect((await screen.findByTestId('schaetzung-geladen')).textContent).toBe('offen')
    expect(screen.getByTestId('strom-fertig-erstattung').textContent).toBe('Die Schätzung ist noch offen. Prüfe die ausstehenden Angaben.')
  })

  // The whole statement of the hero, label and figure, as the cockpit's hero words the same result.
  it.each([
    ['a refund range', { from: 400, to: 500 }, 'Voraussichtliche Erstattung400–500\u00a0€'],
    ['a back-payment range, as a back payment', { from: -500, to: -400 }, 'Voraussichtliche Nachzahlung400–500\u00a0€'],
    ['a range across zero, with both sides named', { from: -100, to: 300 }, 'Voraussichtliches Ergebnis100\u00a0€ Nachzahlung bis 300\u00a0€ Erstattung'],
    ['a range across zero whose bounds carry cents, in whole euros rounded outward', { from: -100.4, to: 300.2 }, 'Voraussichtliches Ergebnis101\u00a0€ Nachzahlung bis 301\u00a0€ Erstattung'],
    ['a refund as one figure', { from: 250, to: 250 }, 'Voraussichtliche Erstattung250\u00a0€'],
    ['a back payment as one figure', { from: -250, to: -250 }, 'Voraussichtliche Nachzahlung250\u00a0€'],
  ])('shows %s', async (_what, result, text) => {
    serve(PENSIONER)
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/steuerschaetzung`, () => HttpResponse.json({ kind: 'spanne', result, missing: [] }, { status: 200 })))
    renderStrom('fertig')
    const hero = await screen.findByTestId('strom-fertig-erstattung')
    await waitFor(() => expect(hero.textContent).toBe(text))
  })

  it('leads from an open step to its page', async () => {
    serve(PENSIONER)
    // The pension is genuinely still open. With the default fixture (`bestimmt`) the step only
    // looked open while `/rente` was loading and moved to „übernommen“ once it answered — the
    // click used to land in that gap.
    server.use(
      http.get(`*/v1/steuerjahre/${YEAR}/rente`, () =>
        HttpResponse.json({ kind: null, jahresbetrag: { kind: 'offen' }, rentenbeginnJahr: { kind: 'offen' }, alterBeiRentenbeginn: { kind: 'offen' }, items: [], status: { kind: 'offen' } }, { status: 200 }),
      ),
    )
    const onGo = vi.fn()
    renderStrom('fertig', { onGo })
    fireEvent.click(await screen.findByTestId('strom-offen-rente'))
    expect(onGo).toHaveBeenCalledWith({ kind: 'maske', id: 'rente' })
  })
})

describe('corrections from the summary', () => {
  it.each(['A', 'B', 'second'])('focuses and saves the missing travel days for %s only', async mode => {
    const partner = mode !== 'A'
    const second = mode === 'second'
    const who = partner ? 'B' : 'A'
    const saved: { person: string; input: unknown }[] = []
    const url = '*/v1/steuerjahre/2025/arbeitsweg'
    const person = (request: Request) => new URL(request.url).searchParams.get('person') ?? 'A'
    serve({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Nein' })
    server.use(
      http.get('*/v1/steuerjahre/2025/kopplung', () => HttpResponse.json({ filingType: 'zusammen', personBHasOwnAccount: false, personB: { firstName: 'Alex' } })),
      http.get('*/v1/steuerjahre/2025/ausdruck/pruefung', () => HttpResponse.json({
        missing: saved.length ? [] : [partner ? 'arbeitswegUnvollstaendigB' : 'arbeitswegUnvollstaendig'],
      })),
      http.get(url, ({ request }) => HttpResponse.json({ inputs: {
        workdays: [1, 2, 3, 4, 5], vacationDays: 0, sickDays: 0, homeOfficeDays: 0,
        sickDaysKnown: false, oneWayKm: 15, transport: 'pkw', workplace: 'Ulm', publicHolidayRegion: 'BW',
        travelDays: second || person(request) !== who ? 100 : null,
        ...(second ? { periodTo: '31.08.2025', secondFrom: '01.09.2025', secondOneWayKm: 18, secondTransport: 'pkw', secondWorkplace: 'Neu-Ulm', secondPublicHolidayRegion: 'BY' } : {}),
      } })),
      http.put(url, async ({ request }) => {
        const input = await request.json()
        saved.push({ person: person(request), input })
        return HttpResponse.json({ inputs: input })
      }),
    )
    renderStrom('fertig')
    fireEvent.click(await screen.findByTestId('strom-fahrten-' + who))
    const field = await screen.findByTestId(second ? 'arbeitsweg-zweiter-fahrtage' : 'arbeitstage-fahrtage')
    await waitFor(() => expect(document.activeElement === field).toBe(true))
    expect(field.getAttribute('aria-label')).toContain('Tatsächliche Fahrtage')
    expect(field.getAttribute('placeholder')).toBe('Anzahl der Tage')
    fireEvent.change(field, { target: { value: '40' } })
    fireEvent.click(screen.getByText('Weiter'))
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ person: who, input: second ? { secondTravelDays: 40, travelDays: 100 } : { travelDays: 40 } }))
    expect(await screen.findByTestId('strom-fertig-erstattung')).toBeTruthy()
    await waitFor(() => expect(screen.queryByTestId('strom-fahrten-' + who)).toBeNull())
  })
})

describe('download access on the interview summary', () => {
  it.each([
    ['offen', { amountCents: 3499, currency: 'eur' }, 'einmalig 34,99 € für 2025'],
    ['offen', null, 'Preis vor der Zahlung'],
    ['freigeschaltet', null, '2025 ist schon freigeschaltet'],
    ['nicht-verfuegbar', null, 'Der PDF-Download ist gerade nicht verfügbar. Die Druckprüfung ist kostenlos.'],
  ] as const)('shows %s access before opening the print review', async (status, price, message) => {
    serve(PENSIONER)
    const onOpenSubmission = vi.fn()
    server.use(http.get(`*/v1/steuerjahre/${YEAR}/freischaltung`, () => HttpResponse.json({ status, price })))
    renderStrom('fertig', { onOpenSubmission })
    const hint = await screen.findByTestId('strom-druck-zugang')
    expect(hint.textContent?.replace(/\u00a0/g, ' ')).toContain(message)
    expect(onOpenSubmission).not.toHaveBeenCalled()
  })
})
