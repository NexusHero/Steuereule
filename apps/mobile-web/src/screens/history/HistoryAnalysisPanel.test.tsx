// ADR-0126 — the six analyses of a Bescheid year in „Entwicklung über die Jahre“, against the `GET /v1/verlauf`
// wire of the example household: only 2024 has a Bescheid, so only 2024 carries values; every other year is a
// gap that says why. Each analysis has its detail rows, its data table and the owl's one sentence.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { renderWithQuery } from '../../../test/test-render'
import { server } from '../../../test/test-msw-server'
import { HISTORY_WITH_TRENDS, TRENDS } from '../../../test/test-history-trends-fixture'
import { HistoryDevelopmentScreen } from './HistoryDevelopmentScreen'

const text = (id: string) => (screen.getByTestId(id).textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')

async function open(chip: string, response = HISTORY_WITH_TRENDS) {
  server.use(http.get('*/v1/verlauf', () => HttpResponse.json(response)))
  renderWithQuery(<HistoryDevelopmentScreen isGuest={false} openYear={2025} onBack={vi.fn()} onOpenYearDetail={vi.fn()} onOpenDrafts={vi.fn()} />, { language: 'de' })
  fireEvent.click(await screen.findByTestId(`verlauf-auswertung-${chip}`))
  fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
}

beforeEach(() => {
  Object.defineProperty(document.documentElement, 'clientWidth', { value: 0, configurable: true })
  window.dispatchEvent(new Event('resize'))
})

describe('HistoryAnalysisPanel', () => {
  it('replaces the key figure’s chart, marks the chip and returns to the key figure', async () => {
    await open('gesenkt')
    expect(screen.getByTestId('verlauf-auswertung-gesenkt').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('verlauf-kennzahl-erstattung').getAttribute('aria-selected')).toBe('false')
    expect(text('verlauf-karte-titel')).toBe('Was die Steuer gesenkt hat')
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-erstattung'))
    expect(text('verlauf-karte-titel')).toBe('Erstattung und Nachzahlung')
  })

  it('walks the waterfall from the tax without deductions to the assessed tax and marks a step taken from the filing', async () => {
    await open('gesenkt')
    const wf = text('verlauf-wasserfall')
    expect(wf).toContain('Steuer ohne Abzüge16.800 €')
    expect(text('verlauf-wasserfall-werbungskosten')).toContain('− 1.300 €')
    expect(text('verlauf-wasserfall-kinderfreibetrag')).toContain('Kinderfreibetrag (wie erklärt)')
    expect(wf).toContain('Festgesetzte Steuer12.290 €')
    expect(wf).toContain('Zusammen 4.510 € weniger Steuer.')
    expect(text('verlauf-eule')).toContain('2024 hätte die Steuer ohne Abzüge 16.800 € betragen, festgesetzt wurden 12.290 €. Am meisten hat Vorsorge gebracht.')
  })

  it('says what part of 1.000 € more stays tax-free through the higher contributions, or that this is not counted', async () => {
    await open('tausend')
    expect(text('verlauf-auswertung-detail')).toContain('Davon bleiben 188 € steuerfrei, weil die höheren Beiträge als Vorsorgeaufwendungen abziehbar sind.')
    fireEvent.click(screen.getByTestId('verlauf-person-B'))
    expect(text('verlauf-auswertung-detail')).toContain('Das ist hier nicht eingerechnet, weil die Beitragszeilen der Lohnbescheinigung fehlen.')
  })

  it('asks before any time is counted: the notice stands above „Pro Stunde“ until it is answered', async () => {
    let informed = false
    const answers: unknown[] = []
    server.use(
      http.get('*/v1/aktive-zeit', () => HttpResponse.json({ tracking: informed, informed, years: [] })),
      http.put('*/v1/aktive-zeit', async ({ request }) => {
        answers.push(await request.json())
        informed = true
        return HttpResponse.json({ tracking: true, informed: true, years: [] })
      }),
    )
    await open('gesenkt')
    expect(screen.queryByTestId('aktive-zeit-hinweis')).toBeNull()
    fireEvent.click(screen.getByTestId('verlauf-auswertung-proStunde'))
    fireEvent.click(await screen.findByTestId('aktive-zeit-hinweis-zaehlen'))
    await waitFor(() => expect(screen.queryByTestId('aktive-zeit-hinweis')).toBeNull())
    expect(answers).toEqual([{ tracking: true }])
  })

  it('says a year without a Bescheid has no value', async () => {
    await open('gesenkt')
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2025'))
    expect(text('verlauf-auswertung-detail')).toContain('Für 2025 liegt kein Bescheid vor.')
  })

  it('shows what is left of 1.000 € more for Person A when „Wir beide“ is picked, and says so', async () => {
    await open('tausend')
    expect(text('verlauf-auswertung-summe')).toContain('471 €')
    expect(text('verlauf-auswertung-detail')).toContain('52,9 % gehen an Steuer und Sozialabgaben.')
    expect(text('verlauf-hinweis-person')).toBe('Diese Auswertung gibt es nur je Person; gezeigt wird Person A.')
    fireEvent.click(screen.getByTestId('verlauf-person-B'))
    expect(text('verlauf-auswertung-summe')).toContain('495 €')
    expect(screen.queryByTestId('verlauf-hinweis-person')).toBeNull()
  })

  it('shows the net in today’s prices with the nominal net beside it', async () => {
    await open('nettoReal')
    expect(text('verlauf-auswertung-summe')).toContain('Netto in Preisen von 2025')
    expect(text('verlauf-auswertung-summe')).toContain('74.100 €')
  })

  it('shows the exchange-rate effect against the previous year’s rate', async () => {
    await open('wechselkurs')
    expect(text('verlauf-auswertung-detail')).toContain('Kurs 20240,9365')
    expect(text('verlauf-auswertung-detail')).toContain('Kurs 20230,9622')
    expect(text('verlauf-auswertung-summe')).toContain('+830 €')
    expect(text('verlauf-eule')).toContain('2024 lag der Kurs bei 0,9365, im Vorjahr bei 0,9622.')
  })

  it('shows the splitting advantage of the couple', async () => {
    await open('splitting')
    expect(text('verlauf-auswertung-summe')).toContain('−120 €')
    expect(text('verlauf-eule')).toContain('2024 wäre einzeln um 120 € günstiger gewesen.')
  })

  it('says the time is not measured yet for a year before the counter', async () => {
    await open('proStunde')
    expect(text('verlauf-auswertung-detail')).toContain('Für 2024 wurde keine Zeit gemessen.')
    expect(text('verlauf-eule')).toContain('Für die Jahre mit Bescheid habe ich noch keine Zeit gemessen.')
  })

  it('shows the saving per hour once time was measured', async () => {
    const measured = { ...HISTORY_WITH_TRENDS, trends: { ...TRENDS, analysis: [{ ...TRENDS.analysis[0]!, perHour: { activeMinutes: 135, savingEur: 1800, perHourEur: 800 } }] } }
    await open('proStunde', measured)
    expect(text('verlauf-auswertung-detail')).toContain('2 Std. 15 Min.')
    expect(text('verlauf-auswertung-summe')).toContain('800 €')
  })

  it('lists the years in the data table, a dash for the years without a Bescheid', async () => {
    await open('gesenkt')
    fireEvent.click(screen.getByTestId('verlauf-datentabelle-umschalten'))
    const rows = within(screen.getByTestId('verlauf-datentabelle')).getAllByRole('row').map((r) => (r.textContent ?? '').replace(/[\u00a0\u202f]/g, ' '))
    expect(rows).toContain('202416.800 €12.290 €4.510 €')
  })
})
