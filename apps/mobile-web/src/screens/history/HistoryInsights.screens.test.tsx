// ADR-0120 — the insights across the years at the figure they explain, on the screens, against the wire shape of
// `GET /v1/verlauf` (`trends`): the tax-rate split at the Steuerquote, the real figures at Brutto/Netto, the class average at the work
// expenses, the couple's series, the balance and the room for retirement provisions on „Entwicklung“, the unusual positions on
// the year's page, the refund wait on „Unterlagen“. Each is one line whose derivation opens on a tap; none shows where the API sends nothing.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { renderWithQuery } from '../../../test/test-render'
import { server } from '../../../test/test-msw-server'
import { HISTORY_NO_TRENDS, HISTORY_WITH_TRENDS } from '../../../test/test-history-trends-fixture'
import type { YearHistoryResponseDto } from '@steuereule/api-client'
import { HistoryDevelopmentScreen } from './HistoryDevelopmentScreen'
import { HistoryDocumentsScreen } from './HistoryDocumentsScreen'
import { HistoryYearScreen } from './HistoryYearScreen'

const plain = (value: string | null) => (value ?? '').replace(/ /g, ' ')
const text = (id: string) => plain(screen.getByTestId(id).textContent)
/** The derivation's rows as the list a screen reader hears, each item its label and its value. */
const rowsOf = (id: string) => within(screen.getByTestId(id)).getAllByRole('listitem').map((row) => Array.from(row.children, (cell) => plain(cell.textContent)))
const serve = (body: YearHistoryResponseDto) => server.use(http.get('*/v1/verlauf', () => HttpResponse.json(body)))

function setViewportWidth(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true })
  window.dispatchEvent(new Event('resize'))
}

async function renderDevelopment(body: YearHistoryResponseDto, language: 'de' | 'en' = 'de') {
  serve(body)
  renderWithQuery(<HistoryDevelopmentScreen isGuest={false} openYear={2026} onBack={vi.fn()} />, { language })
  await screen.findByTestId('verlauf-karte')
}

/** The line's button, found inside its own container: `aria-expanded` is the state a screen reader hears. */
const lineButton = (id: string) => within(screen.getByTestId(id)).getByRole('button')

beforeEach(() => setViewportWidth(0))

describe('„Entwicklung“ — at the figure', () => {
  it('asks „Warum?“ at the Steuerquote of the picked Bescheid year, and opens tariff, income, deductions on a tap', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-steuerquote'))
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
    expect(text('verlauf-warum-2024')).toBe('Warum? Von 13,8 % (2023) auf 13,0 % (2024)▸')
    expect(screen.queryByTestId('verlauf-warum-2024-herleitung')).toBeNull()
    expect(lineButton('verlauf-warum-2024').getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(lineButton('verlauf-warum-2024'))
    expect(lineButton('verlauf-warum-2024').getAttribute('aria-expanded')).toBe('true')
    expect(rowsOf('verlauf-warum-2024-herleitung')).toEqual([
      ['Tarif', '−0,4 Pp.'],
      ['Einkommen', '+0,3 Pp.'],
      ['Abzüge', '−0,6 Pp.'],
      ['Sonstiges', '−0,1 Pp.'],
      ['Änderung der Steuerquote', '−0,8 Pp.'],
    ])
    expect(text('verlauf-warum-2024-herleitung')).toContain('erst der Tarif 2024 auf das Einkommen von 2023')
  })

  it('says why there is no split across a change of the filing type, and has no line where there is no split', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-steuerquote'))
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2023'))
    expect(text('verlauf-warum-2023')).toContain('Die Veranlagungsart hat gewechselt')
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2022'))
    expect(screen.queryByTestId('verlauf-warum-2022')).toBeNull()
  })

  it('shows Brutto and Netto in prices of the reference year at the Netto detail, the cold progression in euros on a tap', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-netto'))
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
    expect(text('verlauf-real-2024')).toContain('In Preisen von 2025: Brutto 98.600 € · Netto 74.100 €')
    fireEvent.click(lineButton('verlauf-real-2024'))
    const derivation = text('verlauf-real-2024-herleitung')
    expect(derivation).toContain('Quelle: Statistisches Bundesamt, Tabelle 61111-0001')
    expect(rowsOf('verlauf-real-2024-herleitung')).toContainEqual(['Kalte Progression', '+190 €'])
    // A year without a final index has no real figure.
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2026'))
    expect(screen.queryByTestId('verlauf-real-2026')).toBeNull()
  })

  it('shows the real figures for the household only, not beside one person’s gross and net', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-netto'))
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
    fireEvent.click(screen.getByTestId('verlauf-person-B'))
    expect(screen.queryByTestId('verlauf-real-2024')).toBeNull()
  })

  it('names the class average at the work expenses of the person the API sent a hint for', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-werbungskosten'))
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2025'))
    expect(text('verlauf-statistik-2025-A')).toContain('Person A: Im Schnitt deiner Lohnklasse: 1.480 € (Destatis, 2022)')
    expect(screen.queryByTestId('verlauf-statistik-2025-B')).toBeNull()
    fireEvent.click(lineButton('verlauf-statistik-2025-A'))
    expect(text('verlauf-statistik-2025-A-herleitung')).toContain('keine Daten anderer Nutzer')
    fireEvent.click(screen.getByTestId('verlauf-person-B'))
    expect(screen.queryByTestId('verlauf-statistik-2025-A')).toBeNull()
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
    expect(screen.queryByTestId('verlauf-statistik-2024-A')).toBeNull()
  })

  it('shows the couple’s advantage as a series with „etwa“, its table, and the year’s comparison on a picked year', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    const card = within(screen.getByTestId('verlauf-paare-serie'))
    expect(card.getByRole('heading', { name: 'Zusammen oder einzeln über die Jahre' })).toBeTruthy()
    expect(screen.getByTestId('verlauf-paare-serie-diagramm')).toBeTruthy()
    fireEvent.click(screen.getByTestId('verlauf-paare-serie-tabelle-umschalten'))
    const table = text('verlauf-paare-serie-tabelle')
    expect(table).toContain('etwa +940–1.180 €')
    expect(table).toContain('etwa −120 €')
    fireEvent.click(screen.getByTestId('verlauf-paare-serie-diagramm-jahr-2023'))
    expect(text('verlauf-paare-2023')).toContain('Zusammen veranlagt hat etwa 940 € bis 1.180 € gebracht.')
  })

  it('sums the balance exactly by Bescheid, the estimates apart, and says „seit“ for the owl as an estimate at the confirmation', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    expect(rowsOf('verlauf-bilanz').slice(0, 3)).toEqual([
      ['Einkommensteuer laut Bescheid', '36.069 €'],
      ['Einkommensteuer, geschätzt (Jahre ohne Bescheid)', '12.870–13.000 € (Schätzung)'],
      ['Erstattungen erhalten', '1.412 €'],
    ])
    expect(text('verlauf-bilanz')).not.toContain('Nachzahlungen')
    expect(text('verlauf-bilanz-eule')).toContain('Seit 05.10.2026: etwa +250 € bis +390 € durch 2 bestätigte Vorschläge der Eule, geschätzt zum Zeitpunkt der Bestätigung.')
    fireEvent.click(lineButton('verlauf-bilanz-rechnung'))
    expect(text('verlauf-bilanz-rechnung-herleitung')).toContain('Jahre 2022, 2023 und 2024')
  })

  it('leaves the owl line out before the first confirmed draft', async () => {
    await renderDevelopment({ ...HISTORY_WITH_TRENDS, trends: { ...HISTORY_WITH_TRENDS.trends, balance: { ...HISTORY_WITH_TRENDS.trends.balance, owl: null } } })
    expect(screen.getByTestId('verlauf-bilanz')).toBeTruthy()
    expect(screen.queryByTestId('verlauf-bilanz-eule')).toBeNull()
  })

  it('shows the room for retirement provisions of the picked year, and for an open year what 1.000 € more would bring as a range', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2025'))
    expect(text('verlauf-rente-2025')).toContain('4.200 € von höchstens 29.344 € Basisvorsorge eingetragen, 25.144 € sind noch frei')
    expect(screen.queryByTestId('verlauf-rente-mehr-2025')).toBeNull()
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2026'))
    expect(text('verlauf-rente-2026')).toContain('Noch keine Basisvorsorge eingetragen')
    expect(text('verlauf-rente-mehr-2026')).toContain('1.000 € mehr würden etwa 280–330 € Steuer sparen')
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
    expect(screen.queryByTestId('verlauf-rente')).toBeNull()
  })

  it('shows each person’s room for two single returns, and a line instead of a figure where a partner is unknown', async () => {
    const t = HISTORY_WITH_TRENDS.trends
    await renderDevelopment({
      ...HISTORY_WITH_TRENDS,
      trends: {
        ...t,
        pensionRoom: [{ year: 2025, person: 'A', open: false, cap: 16672, entered: 2000, room: 14672, whatIf: null }],
        pensionRoomUnavailable: [{ year: 2025, person: 'B', reason: 'partner-unbekannt' }],
      },
    })
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2025'))
    expect(text('verlauf-rente-2025-A')).toContain('Person A: 2.000 € von höchstens 16.672 €')
    expect(text('verlauf-rente-fehlt-2025-B')).toBe('Für den Spielraum fehlen die Vorsorgebeiträge von Person B (Lohnsteuerbescheinigung).')
    expect(screen.queryByTestId('verlauf-rente-2025-B')).toBeNull()
  })

  it('shows none of it where the API sends no insights (a fresh account)', async () => {
    await renderDevelopment(HISTORY_NO_TRENDS)
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-steuerquote'))
    fireEvent.click(screen.getByTestId('verlauf-diagramm-jahr-2024'))
    for (const id of ['verlauf-warum-2024', 'verlauf-paare-serie', 'verlauf-bilanz', 'verlauf-rente']) expect(screen.queryByTestId(id)).toBeNull()
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-netto'))
    expect(screen.queryByTestId('verlauf-real-2024')).toBeNull()
    fireEvent.click(screen.getByTestId('verlauf-kennzahl-werbungskosten'))
    expect(screen.queryByTestId('verlauf-statistik-2024-A')).toBeNull()
  })

  it('speaks English as well', async () => {
    await renderDevelopment(HISTORY_WITH_TRENDS, 'en')
    expect(text('verlauf-bilanz')).toContain('Balance over all years')
    expect(text('verlauf-bilanz-eule')).toContain('Since 05.10.2026')
  })

  it('stays out of the group tabs: they replace the key figures and their insights', async () => {
    await renderDevelopment({ ...HISTORY_WITH_TRENDS, prepayments: { ...HISTORY_WITH_TRENDS.prepayments, backPaymentYears: 1, years: [{ year: 2024, refund: -500, backPayment: 500, prepayments: 100, adjustPrepayments: true }], consecutiveBackPayments: 1, averageBackPayment: 500 } })
    fireEvent.click(screen.getByTestId('verlauf-bereich-vorauszahlungen'))
    expect(screen.queryByTestId('verlauf-bilanz')).toBeNull()
  })
})

describe('a year’s page', () => {
  it('has one line per unusual position of the open year, with value, median and years on a tap', async () => {
    serve(HISTORY_WITH_TRENDS)
    renderWithQuery(<HistoryYearScreen year={2026} isGuest={false} onBack={vi.fn()} />)
    await screen.findByTestId('verlauf-jahr-titel')
    expect(text('verlauf-auffaellig-2026-arbeitsmittelA')).toContain('Arbeitsmittel: Das Finanzamt fragt hier oft nach – Belege bereithalten')
    fireEvent.click(lineButton('verlauf-auffaellig-2026-arbeitsmittelA'))
    expect(rowsOf('verlauf-auffaellig-2026-arbeitsmittelA-herleitung')).toEqual([
      ['Dein Wert 2026', '2.600 €'],
      ['Median deiner Jahre 2025, 2024 und 2023', '1.000 €'],
    ])
  })

  it('has none on a year without one', async () => {
    serve(HISTORY_WITH_TRENDS)
    renderWithQuery(<HistoryYearScreen year={2024} isGuest={false} onBack={vi.fn()} />)
    await screen.findByTestId('verlauf-jahr-titel')
    expect(screen.queryByTestId('verlauf-auffaellig-2024')).toBeNull()
  })
})

describe('„Unterlagen“ — the refund waiting at the tax office', () => {
  async function renderDocuments(body: YearHistoryResponseDto, onOpenAllowance?: () => void) {
    serve(body)
    renderWithQuery(<HistoryDocumentsScreen isGuest={false} onBack={vi.fn()} onOpenAllowance={onOpenAllowance} />)
    await screen.findByTestId('verlauf-unterlagen-titel')
  }

  it('counts the months per year, under the time to the Bescheid, with the dates on a tap', async () => {
    await renderDocuments(HISTORY_WITH_TRENDS)
    const card = screen.getByTestId('verlauf-unterlagen-wartezeit')
    const dauer = screen.getByTestId('verlauf-unterlagen-dauer')
    expect(dauer.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(text('verlauf-unterlagen-wartezeit-2024')).toContain('2024: 11 Monate')
    expect(text('verlauf-unterlagen-wartezeit-2022')).toContain('weniger als ein Monat')
    fireEvent.click(lineButton('verlauf-unterlagen-wartezeit-2024'))
    expect(rowsOf('verlauf-unterlagen-wartezeit-2024-herleitung')).toContainEqual(['Gerechnet ab', '01.07.2024'])
  })

  it('points to the existing Freibetrag where the API suggests it, and only there', async () => {
    const onOpenAllowance = vi.fn()
    await renderDocuments(HISTORY_WITH_TRENDS, onOpenAllowance)
    expect(text('verlauf-unterlagen-freibetrag-2024')).toContain('(§ 39a EStG)')
    expect(screen.queryByTestId('verlauf-unterlagen-freibetrag-2023')).toBeNull()
    fireEvent.click(screen.getByTestId('verlauf-unterlagen-freibetrag-link-2024'))
    expect(onOpenAllowance).toHaveBeenCalledOnce()
  })

  it('has no card without a wait', async () => {
    await renderDocuments(HISTORY_NO_TRENDS)
    expect(screen.queryByTestId('verlauf-unterlagen-wartezeit')).toBeNull()
  })
})
