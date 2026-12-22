// ADR-0129: the preview of the running tax year shows the server's estimate, what of it rests on last
// year's values, and what still lowers the tax before the year ends. The cockpit hint appears only when
// the preview adds something to the cockpit.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { YearPreviewDto } from '@steuereule/api-client'
import { noYearPreview, server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { expectFailsClosed, failEveryRequest } from '../../../test/test-every-query-fails'
import { YearPreviewHint } from '../shared/YearPreviewHint'
import { YearPreviewScreen } from './YearPreviewScreen'

const ROUTE = '*/v1/steuerjahre/:jahr/vorschau'

const FROM_LAST_YEAR: YearPreviewDto = {
  taxYear: 2026,
  asOf: '2026-12-09',
  deadline: '2026-12-31',
  basedOnYear: 2025,
  standIns: ['wageTaxCertificate', 'interviewRows'],
  estimate: { kind: 'spanne', result: { from: 620, to: 910 }, incomeTax: { from: 6100, to: 6400 }, taxableIncome: { from: 36000, to: 37000 }, jointAssessment: false },
  levers: [
    { id: 'altersvorsorge', capEur: 30826, enteredEur: 8928, roomEur: 21898, extraEur: 1000, saving: { from: 290, to: 301 } },
    { id: 'haushalt', services: { reductionEur: 0, roomEur: 4000, spendForRoomEur: 20000 }, craftsmen: { reductionEur: 400, roomEur: 800, spendForRoomEur: 4000 } },
    { id: 'pauschale', lumpSumEur: 1230, expensesEur: 1100, gapEur: 130 },
    { id: 'spende', exampleEur: 100, saving: { from: 19, to: 31 } },
  ],
}

const OWN_YEAR: YearPreviewDto = { ...FROM_LAST_YEAR, standIns: [], levers: [FROM_LAST_YEAR.levers[3]!] }

function serve(preview: YearPreviewDto) {
  server.use(http.get(ROUTE, () => HttpResponse.json(preview)))
}

const text = (testID: string) => screen.getByTestId(testID).textContent?.replace(/ /g, ' ') ?? ''

afterEach(() => server.resetHandlers())

describe('YearPreviewScreen', () => {
  it('shows cent-exact reserves, keeps the July change provisional and drops the simulation before saving', async () => {
    serve({ ...OWN_YEAR, asOf: '2026-08-03', estimate: { ...OWN_YEAR.estimate, result: { from: -1200.01, to: -1200 } },
      planning: { people: [{ person: 'A', gaps: [], issues: [], evidence: [], revision: 1 }], remaining: 4, savedEur: 200, includedEur: 0 } })
    const put = vi.fn()
    const route = '*/v1/steuerjahre/:jahr/entwurf/plan'
    server.use(http.get(route, () => HttpResponse.json({ revision: 1, payload: { income: [], rates: [], saved: 20000 } })),
      http.put(route, async ({ request }) => { put(await request.json()); return HttpResponse.json({ revision: 2, payload: null }) }))
    renderWithQuery(<YearPreviewScreen />)
    fireEvent.click(await screen.findByTestId('plan-toggle'))
    expect((await screen.findByTestId('plan-reserve')).textContent).toContain('250,01')
    const input = (id: string, value: string) => fireEvent.change(screen.getByTestId('plan-' + id), { target: { value } })
    input('pay', '4000,01')
    input('from', '01.07.2026')
    input('percent', '80')
    fireEvent.click(screen.getByTestId('plan-try'))
    expect(text('plan-alternative')).toContain('19.200,06')
    expect(put).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('plan-discard'))
    expect(screen.queryByTestId('plan-alternative')).toBeNull()
    input('saved', '249,01')
    input('saved', '249,001')
    expect(screen.queryByTestId('plan-reserve')).toBeNull()
    fireEvent.click(screen.getByTestId('plan-save'))
    expect(put).not.toHaveBeenCalled()
    input('saved', '249,01')
    fireEvent.click(screen.getByTestId('plan-save'))
    await waitFor(() => expect(put).toHaveBeenCalledOnce())
    expect(put.mock.calls[0]![0].payload).toEqual({ income: [], rates: [], saved: 24901 })
  })
  it('shows the estimate as a range and says it is an estimate', async () => {
    serve(FROM_LAST_YEAR)
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    expect((await screen.findByTestId('vorschau-betrag')).textContent?.replace(/ /g, ' ')).toBe('620–910 €')
    expect(text('vorschau-schaetzung')).toContain('Voraussichtliche Erstattung')
    expect(text('vorschau-schaetzung')).toContain('Das ist eine Schätzung als Spanne, kein Bescheid.')
    expect(text('screen-container')).toContain('Vorschau 2026')
    expect(text('screen-container')).toContain('Stand 9. Dezember 2026')
  })

  it('names a back payment as one', async () => {
    serve({ ...FROM_LAST_YEAR, estimate: { ...FROM_LAST_YEAR.estimate, result: { from: -400, to: -150 } } })
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    expect((await screen.findByTestId('vorschau-betrag')).textContent?.replace(/ /g, ' ')).toBe('150–400 €')
    expect(text('vorschau-schaetzung')).toContain('Voraussichtliche Nachzahlung')
  })

  it('names every part that rests on last year and says nothing of it is saved', async () => {
    serve(FROM_LAST_YEAR)
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    expect((await screen.findByTestId('vorschau-vorjahr-wageTaxCertificate')).textContent).toBe('Lohnsteuerbescheinigung')
    expect(text('vorschau-vorjahr-interviewRows')).toBe('Antworten aus dem Interview')
    expect(text('vorschau-grundlage')).toContain('mit dem Wert aus 2025')
    expect(text('vorschau-grundlage')).toContain('Davon wird nichts in 2026 gespeichert.')
  })

  it('says so when the preview stands on the running year alone', async () => {
    serve(OWN_YEAR)
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    await screen.findByTestId('vorschau-grundlage')
    expect(text('vorschau-grundlage')).toContain('Nur mit deinen Angaben für 2026.')
    expect(screen.queryByTestId('vorschau-vorjahr-wageTaxCertificate')).toBeNull()
  })

  it('lists the levers with the server’s figures, each with room and an example', async () => {
    serve(FROM_LAST_YEAR)
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    await screen.findByTestId('vorschau-hebel')
    expect(text('vorschau-hebel')).toContain('Bis 31. Dezember 2026 noch möglich')
    expect(text('vorschau-hebel-altersvorsorge')).toContain('Unter dem Höchstbetrag von 30.826 € sind noch 21.898 € frei. 1.000 € mehr')
    expect(text('vorschau-hebel-altersvorsorge')).toContain('sparen etwa 290–301 €.')
    expect(text('vorschau-hebel-haushalt')).toContain('Handwerker: noch 800 € Steuerermäßigung frei, das sind bis zu 4.000 € Arbeitskosten.')
    expect(text('vorschau-hebel-haushalt')).toContain('Haushaltsnahe Dienste: noch 4.000 € Steuerermäßigung frei, das sind bis zu 20.000 € Arbeitskosten.')
    expect(text('vorschau-hebel-haushalt')).toContain('Es zählt, was du bis 31. Dezember 2026 überweist.')
    expect(text('vorschau-hebel-pauschale')).toContain('Dir fehlen 130 € bis zum Pauschbetrag von 1.230 €.')
    expect(text('vorschau-hebel-spende')).toContain('Eine Spende von 100 € spart etwa 19–31 €.')
    expect(text('vorschau-hebel')).toContain('ohne Solidaritätszuschlag und Kirchensteuer')
  })

  it('leaves a used-up cap out of the § 35a card', async () => {
    serve({ ...OWN_YEAR, levers: [{ id: 'haushalt', services: { reductionEur: 4000, roomEur: 0, spendForRoomEur: 0 }, craftsmen: { reductionEur: 0, roomEur: 1200, spendForRoomEur: 6000 } }] })
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    await screen.findByTestId('vorschau-hebel-haushalt')
    expect(text('vorschau-hebel-haushalt')).toContain('Handwerker: noch 1.200 €')
    expect(text('vorschau-hebel-haushalt')).not.toContain('Haushaltsnahe Dienste')
  })

  it('says when nothing is left to do, and why a joint return shows less', async () => {
    serve({ ...OWN_YEAR, levers: [], estimate: { ...OWN_YEAR.estimate, jointAssessment: true } })
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    await screen.findByTestId('vorschau-hebel')
    expect(text('vorschau-hebel')).toContain('Gerade sehen wir nichts, das deine Steuer bis Jahresende noch senkt.')
    expect(text('vorschau-hebel')).toContain('Bei einer gemeinsamen Erklärung zeigen wir hier bisher nur die Spende.')
  })

  it('without an estimate: says what is missing, shows no figure and no levers', async () => {
    serve({ ...noYearPreview(2026), estimate: { kind: 'offen', missing: ['bruttoarbeitslohn', 'lohnsteuer'] } })
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    expect((await screen.findByTestId('vorschau-ohne-schaetzung')).textContent).toBe('Für eine Vorschau fehlen noch 2 Angaben. Trag sie im Cockpit für 2026 ein.')
    expect(screen.queryByTestId('vorschau-betrag')).toBeNull()
    expect(screen.queryByTestId('vorschau-hebel')).toBeNull()
  })

  it('a case the app does not estimate: says so instead of a figure', async () => {
    serve({ ...noYearPreview(2026), estimate: { kind: 'nicht-moeglich', reason: 'besondere-lebenslage' } })
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    expect((await screen.findByTestId('vorschau-ohne-schaetzung')).textContent).toContain('rechnet die App noch keine Schätzung')
  })

  it('goes back', async () => {
    serve(FROM_LAST_YEAR)
    const onBack = vi.fn()
    renderWithQuery(<YearPreviewScreen taxYear={2026} onBack={onBack} />)
    await screen.findByTestId('vorschau-betrag')
    fireEvent.click(screen.getByLabelText('Zurück zum Cockpit'))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('English', async () => {
    serve(FROM_LAST_YEAR)
    renderWithQuery(<YearPreviewScreen taxYear={2026} />, { language: 'en' })
    await screen.findByTestId('vorschau-betrag')
    expect(text('screen-container')).toContain('Preview 2026')
    expect(text('vorschau-schaetzung')).toContain('Expected refund')
    expect(text('vorschau-vorjahr-wageTaxCertificate')).toBe('Wage tax certificate')
    expect(text('vorschau-hebel-spende')).toContain('A donation of 100 € saves about 19–31 €.')
  })

  it('fails closed (WEB-28): a failed load shows the error state, never a figure', async () => {
    const failing = failEveryRequest()
    renderWithQuery(<YearPreviewScreen taxYear={2026} />)
    expect(await screen.findByTestId('vorschau-fehler')).toBeTruthy()
    expect(screen.queryByTestId('vorschau-betrag')).toBeNull()
    await expectFailsClosed(failing)
  })
})

describe('YearPreviewHint', () => {
  it('shows the figure that rests on last year and opens the page', async () => {
    serve(FROM_LAST_YEAR)
    const onOpen = vi.fn()
    renderWithQuery(<YearPreviewHint taxYear={2026} onOpen={onOpen} />)
    expect((await screen.findByTestId('vorschau-hinweis')).textContent?.replace(/ /g, ' ')).toContain('Vorschau 2026 mit Werten aus 2025: voraussichtlich 620–910 € Erstattung')
    fireEvent.click(screen.getByTestId('vorschau-hinweis-oeffnen'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('on the running year’s own figures: points at what can still be done, without repeating the cockpit’s figure', async () => {
    serve(OWN_YEAR)
    renderWithQuery(<YearPreviewHint taxYear={2026} onOpen={() => undefined} />)
    expect((await screen.findByTestId('vorschau-hinweis')).textContent).toContain('2026: 1 Punkt kann deine Steuer bis Jahresende noch senken.')
    expect(screen.getByTestId('vorschau-hinweis').textContent).not.toContain('Erstattung')
  })

  it.each([
    ['there is no estimate', noYearPreview(2026)],
    ['the preview adds nothing to the cockpit', { ...OWN_YEAR, levers: [] }],
  ])('shows nothing when %s', async (_name, preview) => {
    serve(preview)
    const { client } = renderWithQuery(<YearPreviewHint taxYear={2026} onOpen={() => undefined} />)
    await waitFor(() => expect(client.getQueryCache().getAll().every((query) => query.state.status === 'success')).toBe(true))
    expect(screen.queryByTestId('vorschau-hinweis')).toBeNull()
  })
})
