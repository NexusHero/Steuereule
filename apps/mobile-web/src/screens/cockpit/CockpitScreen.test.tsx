// REQ-001 (steuereule#3, T6/#93) + ticket 15 (Cockpit-Echtdaten) — Cockpit hero card: the
// deterministic stand (point / range / gated) from the core, "N Fragen offen", honest
// loading/empty/error states, i18n de/en, exactly one primary action. Exercises the real
// generated `useCockpitControllerGetCockpitSummary` hook (@steuereule/api-client) against
// `GET /v1/steuerjahre/{jahr}/cockpit`, with MSW mocking the wire shape.
import { confirmAction } from '../../../test/test-confirm'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, act, waitFor } from '@testing-library/react'
import { focusManager } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { CockpitScreen } from './CockpitScreen'
import { useBreakpoint } from '@steuereule/ui'
import { HorizonFrame } from './HorizonFrame'
import { CockpitTask } from './CockpitTask'
import { CockpitYear } from './CockpitYear'
import type { TileDefinition } from '../shared/tiles'
import type { StromStep } from '../shared/stromPlan'
import { STROM_TOPICS } from '@steuereule/core'
import { server } from '../../../test/test-msw-server'
import type { CockpitSummaryDto, InterviewStateDto } from '@steuereule/api-client'
import type { FunnelPath } from '../funnel/KontoWandScreen'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026
const COCKPIT_URL = `*/v1/steuerjahre/${TAX_YEAR}/cockpit`

const LOADED_SUMMARY: CockpitSummaryDto = {
  taxYear: TAX_YEAR,
  status: { kind: 'spanne', from: 49880, to: 50120, openItems: 2, conflicts: 0 },
  openItems: 6,
  submission: null,
}

function mockCockpit(data: CockpitSummaryDto | null, status = 200) {
  // The wire body IS the CockpitSummaryDto (or null) directly — matching the profile client's
  // convention, where the `{ data, status }` envelope is httpClient's own generic wrapper around
  // the parsed JSON, never something the server itself sends.
  server.use(http.get(COCKPIT_URL, () => HttpResponse.json(data, { status })))
}

const INTERVIEW_URL = `*/v1/steuerjahre/${TAX_YEAR}/interview`

function mockInterview(answers: Record<string, string>, done = true) {
  const state: InterviewStateDto = {
    answers,
    nextStep: done ? { kind: 'done' } : { kind: 'question', id: 'kinder' },
    openItems: done ? 0 : 1,
  }
  server.use(http.get(INTERVIEW_URL, () => HttpResponse.json(state, { status: 200 })))
}

function holdNextCockpitResponse(body: CockpitSummaryDto | null): () => void {
  let release: () => void = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get(COCKPIT_URL, async () => {
      await pending
      return HttpResponse.json(body, { status: 200 })
    }),
  )
  return () => release()
}

afterEach(() => focusManager.setFocused(undefined))

function regainFocus() {
  act(() => {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
  })
}

function mockCockpitError() {
  server.use(http.get(COCKPIT_URL, () => HttpResponse.error()))
}

function renderCockpit(opts: {
  lng?: 'de' | 'en'
  isSignedIn?: boolean
  onOpenInterview?: () => void
  onOpenKinder?: () => void
  onOpenOfficialForm?: (year: number) => void
  onOpenPrintout?: (year: number) => void
  onOpenSubmission?: (year: number) => void
  onOpenConfirmation?: (year: number) => void
  onContinuePath?: (path: FunnelPath) => void
  onOpenTile?: (tile: TileDefinition, revisit: boolean) => void
  onYearChange?: (year: number) => void
  onOpenMasterData?: () => void
  onOpenStrom?: (step: StromStep) => void
  taxYear?: number
} = {}) {
  return renderWithQuery(
    <CockpitScreen
      taxYear={opts.taxYear ?? TAX_YEAR}
      {...(opts.isSignedIn !== undefined ? { isSignedIn: opts.isSignedIn } : {})}
      onOpenInterview={opts.onOpenInterview ?? (() => {})}
      {...(opts.onOpenKinder ? { onOpenKinder: opts.onOpenKinder } : {})}
      {...(opts.onOpenOfficialForm ? { onOpenOfficialForm: opts.onOpenOfficialForm } : {})}
      {...(opts.onOpenPrintout ? { onOpenPrintout: opts.onOpenPrintout } : {})}
      {...(opts.onOpenSubmission ? { onOpenSubmission: opts.onOpenSubmission } : {})}
      {...(opts.onOpenConfirmation ? { onOpenConfirmation: opts.onOpenConfirmation } : {})}
      {...(opts.onContinuePath ? { onContinuePath: opts.onContinuePath } : {})}
      {...(opts.onOpenTile ? { onOpenTile: opts.onOpenTile } : {})}
      {...(opts.onYearChange ? { onYearChange: opts.onYearChange } : {})}
      {...(opts.onOpenMasterData ? { onOpenMasterData: opts.onOpenMasterData } : {})}
      {...(opts.onOpenStrom ? { onOpenStrom: opts.onOpenStrom } : {})}
    />,
    { language: opts.lng ?? 'de' },
  )
}

describe('CockpitScreen', () => {
  it('does not tell someone with saved interview progress that the year is empty', async () => {
    mockCockpit(null)
    mockInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
    renderCockpit({ isSignedIn: true, onOpenTile: vi.fn() })
    await screen.findByTestId('cockpit-fortschritt-text')
    expect(screen.queryByText('Noch keine Angaben.')).toBeNull()
  })

  it('keeps the year menu open while the first figures replace the empty cockpit', async () => {
    mockCockpit(null)
    renderCockpit()
    await screen.findByText('Noch keine Angaben.')
    const release = holdNextCockpitResponse(LOADED_SUMMARY)
    regainFocus()
    await screen.findByLabelText('Wird aktualisiert …')
    fireEvent.click(screen.getByTestId('cockpit-year'))
    const year = await screen.findByTestId('jahr-2025')
    release()
    await screen.findByText('Erfasstes Einkommen')
    expect(year.isConnected).toBe(true)
    fireEvent.click(year)
    await waitFor(() => expect(screen.getByTestId('cockpit-year').getAttribute('aria-label')).toContain('2025'))
  })

  it('moves focus around the year menu without changing the open return', async () => {
    const changeYear = vi.fn()
    renderWithQuery(<CockpitYear year={2026} onChange={changeYear} />)
    const trigger = screen.getByTestId('cockpit-year')
    const measure = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 30, 80, 44))
    fireEvent.click(trigger)
    await waitFor(() => expect(measure).toHaveBeenCalled())
    const current = screen.getByRole('radio', { checked: true })
    await waitFor(() => expect(document.activeElement).toBe(current))
    fireEvent.focus(screen.getByTestId('cockpit-year-dismiss'))
    expect(document.activeElement).toBe(current)
    for (const [key, year] of [['ArrowLeft', 2022], ['ArrowRight', 2026], ['ArrowDown', 2025], ['ArrowUp', 2026], ['Shift', 2026]] as const) {
      const focused = document.activeElement
      if (!(focused instanceof HTMLElement)) throw new Error('Expected a focused year option')
      fireEvent.keyDown(focused, { key })
      expect(document.activeElement).toBe(screen.getByTestId(`jahr-${year}`))
    }
    fireEvent.click(current)
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(changeYear).not.toHaveBeenCalled()
  })

  it('keeps the manual path when uploading receipts is unavailable', async () => {
    mockCockpit(null)
    const manual = vi.fn()
    renderWithQuery(<CockpitScreen taxYear={TAX_YEAR} onOpenOwl={vi.fn()} onOpenInterview={manual} />)
    await screen.findByTestId('cockpit-start-owl')
    expect(screen.queryByTestId('cockpit-start-receipts')).toBeNull()
    fireEvent.click(screen.getByTestId('cockpit-interview'))
    expect(manual).toHaveBeenCalledOnce()
  })

  it('presents the desktop action beside the task with its accessible name', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1280, configurable: true })
    window.dispatchEvent(new Event('resize'))
    try {
      const advance = vi.fn()
      function Desktop() {
        return <HorizonFrame bp={useBreakpoint()} refresh={{ pulling: false, onPull: vi.fn() }} page="home" header={null} headline={null}>
          <CockpitTask next={{ label: 'Arbeitsweg', onPress: advance }} />
        </HorizonFrame>
      }
      renderWithQuery(<Desktop />)
      expect(screen.getByTestId('cockpit-task').style.flexDirection).toBe('row')
      fireEvent.click(screen.getByRole('button', { name: 'Weiter: Arbeitsweg' }))
      expect(advance).toHaveBeenCalledOnce()
    } finally {
      Reflect.deleteProperty(document.documentElement, 'clientWidth')
      window.dispatchEvent(new Event('resize'))
    }
  })

  it('shows a real loading state while the summary is fetched', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()
    expect(screen.getByLabelText('Dein Cockpit wird geladen …')).toBeTruthy()

    await screen.findByText('Erfasstes Einkommen')
    expect(screen.queryByLabelText('Dein Cockpit wird geladen …')).toBeNull()
  })

  it.each([375, 768, 1280])('keeps all entry paths available in an empty year at %i pixels', async (width) => {
    Object.defineProperty(document.documentElement, 'clientWidth', { value: width, configurable: true })
    window.dispatchEvent(new Event('resize'))
    try {
      mockCockpit(null)
      const manual = vi.fn()
      renderWithQuery(<CockpitScreen taxYear={TAX_YEAR} onOpenOwl={vi.fn()} onOpenReceipts={vi.fn()} onOpenInterview={manual} />)
      expect(await screen.findByTestId('cockpit-start-owl')).toBeTruthy()
      if (width === 375) expect(screen.getByTestId('owl-mark-tinte')).toBeTruthy()
      expect(screen.queryByTestId('owl-mark-funke')).toBeNull()
      expect(screen.getByTestId('cockpit-start-receipts')).toBeTruthy()
      fireEvent.click(screen.getByTestId('cockpit-interview'))
      expect(manual).toHaveBeenCalledOnce()
    } finally {
      Reflect.deleteProperty(document.documentElement, 'clientWidth')
      window.dispatchEvent(new Event('resize'))
    }
  })

  it('guides a signed-in empty year and keeps individual topics available', async () => {
    mockCockpit(null)
    const owl = vi.fn()
    const receipts = vi.fn()
    renderWithQuery(<CockpitScreen taxYear={TAX_YEAR} onOpenOwl={owl} onOpenReceipts={receipts} />)
    fireEvent.click(await screen.findByTestId('cockpit-start-owl'))
    fireEvent.click(screen.getByTestId('cockpit-start-receipts'))
    expect(owl).toHaveBeenCalledOnce()
    expect(receipts).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('cockpit-bescheid')).toBeNull()
    fireEvent.click(screen.getByTestId('cockpit-topics'))
    expect(screen.getByTestId('cockpit-bescheid')).toBeTruthy()
    fireEvent.click(screen.getByTestId('cockpit-topics'))
    expect(screen.queryByTestId('cockpit-bescheid')).toBeNull()
  })

  it('names the most recent saved interview field after re-entry', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(INTERVIEW_URL, () => HttpResponse.json({
      answers: { job: 'Angestellt', spenden: 'Ja', 'spenden-betrag': '180' },
      nextStep: { kind: 'done' }, openItems: 0, lastQuestionId: 'spenden-betrag',
    })))
    renderCockpit()
    expect(await screen.findByText(/Zuletzt im Interview.*Spendenbetrag/)).toBeTruthy()
  })

  it('renders the spanne from the API (never hard-coded)', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    expect(await screen.findByText('49.880–50.120 €')).toBeTruthy()
  })

  it('says the income is still open instead of inventing a range like 0–120 €', async () => {
    mockCockpit({
      taxYear: TAX_YEAR,
      status: { kind: 'spanne', from: 0, to: 120, openItems: 2, conflicts: 0, unconfirmedItems: 0, unconfirmedSum: 0 },
      openItems: 0,
      submission: null,
    })
    renderCockpit()

    expect(await screen.findByText('Noch offen')).toBeTruthy()
    expect(screen.queryByText('0–120 €')).toBeNull()
  })

  it('renders a settled point value with no range dashes (ADR-015)', async () => {
    mockCockpit({ taxYear: TAX_YEAR, status: { kind: 'bestimmt', value: 50000 }, openItems: 0, submission: null })
    renderCockpit()

    expect(await screen.findByText('50.000 €')).toBeTruthy()
    expect(screen.queryByText(/–/)).toBeNull()
  })

  it('renders the gated stand honestly, naming the gated Einkunftsart, never a fake number (ADR-032)', async () => {
    mockCockpit({ taxYear: TAX_YEAR, status: { kind: 'gated', sum: 50000, gated: ['Gewerbe'] }, openItems: 0, submission: null })
    renderCockpit()

    expect(await screen.findByText('Selbstständigkeit rechnen wir noch nicht.')).toBeTruthy()
    expect(screen.getByText('Gewerbe kann SteuerEule noch nicht rechnen. Dein erfasstes Einkommen bleibt sichtbar — abgegeben wird erst, wenn alles drin ist.')).toBeTruthy()
  })

  it('shows the plural "N Fragen offen" copy read from the API', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    expect(await screen.findByText('6 Fragen offen')).toBeTruthy()
  })

  it('shows the singular "1 Frage offen" copy when exactly one item is open', async () => {
    mockCockpit({ ...LOADED_SUMMARY, openItems: 1 })
    renderCockpit()

    expect(await screen.findByText('1 Frage offen')).toBeTruthy()
  })

  it('says nothing about open questions when none is open', async () => {
    mockCockpit({ ...LOADED_SUMMARY, openItems: 0 })
    renderCockpit()

    await screen.findByText('Erfasstes Einkommen')
    expect(screen.queryByText('0 Fragen offen')).toBeNull()
  })

  it('leaves the open items to the Herkunft instead of counting them a second time', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    expect(await screen.findByText('6 Fragen offen')).toBeTruthy()
    expect(screen.queryByText('2 Posten offen')).toBeNull()
  })

  it('reveals provenance (Herkunft) on tap, consistent with the shown range', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    await screen.findByText('Erfasstes Einkommen')
    fireEvent.click(screen.getByText('Herkunft'))
    expect(screen.getByText('Solange Angaben offen sind, zeigen wir eine Spanne statt eines festen Betrags.')).toBeTruthy()
    expect(screen.queryByText(/ADR-/)).toBeNull()
    expect(screen.getByText('2 offene Posten × 60 € Unsicherheit')).toBeTruthy()
  })

  it('shows the appbar title and tax year pill', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    await screen.findByText('Erfasstes Einkommen')
    expect(screen.getByText('SteuerEule')).toBeTruthy()
    expect(screen.getByTestId('cockpit-year').getAttribute('aria-label')).toContain('2026 · läuft')
    expect(screen.getByTestId('cockpit-year').textContent).toContain('2026 · läuft')
    expect(screen.getByRole('heading', { name: 'Cockpit' })).toBeTruthy()
    expect(screen.queryByTestId('jahr-2025')).toBeNull()
    fireEvent.click(screen.getByTestId('cockpit-year'))
    expect(screen.getByRole('radio', { checked: true }).textContent).toContain('2026')
    fireEvent.click(screen.getByTestId('cockpit-year-dismiss'))
    expect(screen.queryByTestId('jahr-2025')).toBeNull()
  })

  it('shows "Fragen beantworten" as the primary CTA while items are open, and reaches the Minimal-Gate', async () => {
    mockCockpit(LOADED_SUMMARY)
    const onOpenInterview = vi.fn()
    renderCockpit({ onOpenInterview })

    await screen.findByText('Erfasstes Einkommen')
    expect(screen.getByText('Fragen beantworten')).toBeTruthy()

    fireEvent.click(screen.getByText('Fragen beantworten'))
    expect(onOpenInterview).toHaveBeenCalledOnce()
  })

  it('offers no manual refresh button — the data refreshes itself', async () => {
    mockCockpit({ ...LOADED_SUMMARY, openItems: 0 })
    renderCockpit()

    await screen.findByText('Erfasstes Einkommen')

    expect(screen.queryByText('Aktualisieren')).toBeNull()
  })

  it('refetches the summary when the app regains focus', async () => {
    let calls = 0
    server.use(
      http.get(COCKPIT_URL, () => {
        calls += 1
        return HttpResponse.json({ ...LOADED_SUMMARY, openItems: calls }, { status: 200 })
      }),
    )
    renderCockpit()
    await screen.findByText('1 Frage offen')

    regainFocus()

    await screen.findByText('2 Fragen offen')
    expect(calls).toBe(2)
  })

  it.each([
    ['loaded', LOADED_SUMMARY, 'Erfasstes Einkommen'],
    ['empty', null, 'Noch keine Angaben.'],
  ] as const)('shows a quiet indicator in the header while refreshing, from the %s state', async (_state, body, visibleText) => {
    mockCockpit(body)
    renderCockpit()
    await screen.findByText(visibleText)
    const release = holdNextCockpitResponse(body)

    regainFocus()

    await screen.findByLabelText('Wird aktualisiert …')
    release()
    await waitFor(() => expect(screen.queryByLabelText('Wird aktualisiert …')).toBeNull())
  })

  it('shows an honest empty state ("noch keine Angaben") when the API has no tax year yet, never mock data', async () => {
    mockCockpit(null)
    renderCockpit()

    await screen.findByText('Noch keine Angaben.')
    // The heading and the way in say it all: no paragraph under it.
    expect(screen.queryByText(/Für dieses Steuerjahr liegen noch keine Angaben vor/)).toBeNull()
    expect(screen.queryByText('Erfasstes Einkommen')).toBeNull()
  })

  it('offers "Fragen beantworten" from the empty state too — the only way a brand-new account ever reaches the Minimal-Gate', async () => {
    mockCockpit(null)
    const onOpenInterview = vi.fn()
    renderCockpit({ onOpenInterview })

    await screen.findByText('Noch keine Angaben.')
    fireEvent.click(screen.getByText('Fragen beantworten'))
    expect(onOpenInterview).toHaveBeenCalledOnce()
  })

  it('shows a retryable error state on a genuine network failure, and recovers on retry', async () => {
    mockCockpitError()
    renderCockpit()

    await screen.findByText('Das hat nicht geklappt.')
    expect(screen.getByText('Dein Cockpit konnte nicht geladen werden. Prüf die Verbindung und versuch es noch mal.')).toBeTruthy()
    expect(screen.queryByText('Erfasstes Einkommen')).toBeNull()

    mockCockpit(LOADED_SUMMARY)
    fireEvent.click(screen.getByText('Noch mal versuchen'))
    await screen.findByText('Erfasstes Einkommen')
  })

  it('treats a non-200 response as an honest error, not a silent empty/loaded fallthrough', async () => {
    server.use(http.get(COCKPIT_URL, () => HttpResponse.json(null, { status: 500 })))
    renderCockpit()

    expect(await screen.findByText('Das hat nicht geklappt.')).toBeTruthy()
  })

  it('switches to English when the locale changes (ADR-0006)', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit({ lng: 'en' })

    expect(await screen.findByText('Recorded income')).toBeTruthy()
    expect(screen.getByText('6 questions still open')).toBeTruthy()
    expect(screen.getByTestId('cockpit-year').getAttribute('aria-label')).toContain('Choose tax year')
    expect(screen.getByText('Answer questions')).toBeTruthy()
  })

  it('renders the empty and error states in English too', async () => {
    mockCockpit(null)
    renderCockpit({ lng: 'en' })
    expect(await screen.findByText('No details yet.')).toBeTruthy()

    mockCockpitError()
    renderCockpit({ lng: 'en' })
    expect(await screen.findByText("That didn't work.")).toBeTruthy()
  })

  // --- Ticket 10.8 M3 (ADR-022/021) — Jahr-Auswahl + Übernahme-Hinweis --------------------

  it('ADR-022: die Jahr-Auswahl zeigt das aktuelle Jahr und 4 Rückjahre; ein Klick lädt das gewählte Jahr', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get('*/v1/steuerjahre/2025/cockpit', () =>
        HttpResponse.json({ taxYear: 2025, status: { kind: 'bestimmt', value: 42000 }, openItems: 0 }),
      ),
    )
    renderCockpit()

    await screen.findByText('Erfasstes Einkommen')
    fireEvent.click(screen.getByTestId('cockpit-year'))
    for (const y of [2022, 2023, 2024, 2025, 2026]) {
      expect(screen.getByTestId(`jahr-${y}`)).toBeTruthy()
    }

    // Klick auf 2025 → der Cockpit lädt das gewählte Jahr (nie „aktuelle" Werte, ADR-022).
    fireEvent.click(screen.getByTestId('jahr-2025'))
    expect(await screen.findByText('42.000 €')).toBeTruthy()
  })

  it.each([[53000, '53.000'], [52000.1, '52.000,10']] as const)('REQ-032: der Bestätigungs-Hinweis zitiert die Summe %s und nennt die offenen Anlagen', async (sum, expected) => {
    mockCockpit({
      taxYear: TAX_YEAR,
      status: { kind: 'spanne', from: 0, to: 100000 + sum, openItems: 0, conflicts: 0, unconfirmedItems: 2, unconfirmedSum: sum },
      openItems: 0,
      submission: null,
    })
    server.use(
      http.get('*/v1/steuerjahre/2026/bestaetigung', () =>
        HttpResponse.json({
          annexes: [
            { annex: 'anlageN', unconfirmed: 3, values: [] },
            { annex: 'anlageKap', unconfirmed: 1, values: [] },
          ],
        }),
      ),
    )
    renderCockpit()

    expect(await screen.findByText(`${expected} € warten noch auf deine Bestätigung.`)).toBeTruthy()
    expect(screen.getByText('Anlage N · 3 Werte unbestätigt')).toBeTruthy()
    expect(screen.getByText('Anlage KAP · 1 Wert unbestätigt')).toBeTruthy()
  })

  it('REQ-032: „Prüfen & bestätigen“ öffnet den Bestätigungs-Screen für das gezeigte Jahr', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get('*/v1/steuerjahre/2026/bestaetigung', () => HttpResponse.json({ annexes: [{ annex: 'anlageR', unconfirmed: 1, values: [] }] })),
    )
    const onOpenConfirmation = vi.fn()
    renderCockpit({ onOpenConfirmation })

    fireEvent.click(await screen.findByTestId('bestaetigung-oeffnen'))
    expect(onOpenConfirmation).toHaveBeenCalledWith(TAX_YEAR)
  })

  it('REQ-032: nur offene Vorschläge (alles bestätigt) zeigen keinen Hinweis', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get('*/v1/steuerjahre/2026/bestaetigung', () => HttpResponse.json({ annexes: [{ annex: 'anlageN', unconfirmed: 0, values: [] }] })),
    )
    renderCockpit()

    await screen.findByText('49.880–50.120 €')
    expect(screen.queryByTestId('bestaetigung-hinweis')).toBeNull()
  })

  it('REQ-032: ohne unbestätigte Werte erscheint kein Hinweis — auch bei offener Spanne', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    await screen.findByText('49.880–50.120 €')
    expect(screen.queryByTestId('bestaetigung-hinweis')).toBeNull()
  })

  it('#547: an open task of the assistant shows the notice even when every value is confirmed, and opens the screen', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get('*/v1/steuerjahre/2026/bestaetigung', () =>
        HttpResponse.json({ annexes: [], tasks: [{ id: 't1', kind: 'konfession', text: 'Bitte trage deine Konfession ein.', assistant: 'Claude', createdAt: '2026-01-05T10:00:00.000Z' }] }),
      ),
    )
    const onOpenConfirmation = vi.fn()
    renderCockpit({ onOpenConfirmation })

    expect(await screen.findByText('1 Aufgabe von deinem Assistenten')).toBeTruthy()
    // No value waits: the notice does not claim one does.
    expect(screen.queryByText('Neue Werte warten auf deine Bestätigung.')).toBeNull()
    fireEvent.click(screen.getByTestId('bestaetigung-oeffnen'))
    expect(onOpenConfirmation).toHaveBeenCalledWith(TAX_YEAR)
  })

  it('#547: tasks are counted next to the unconfirmed values', async () => {
    mockCockpit(LOADED_SUMMARY)
    const task = (id: string) => ({ id, kind: 'sonstiges', text: 'Bitte prüfen.', assistant: 'Claude', createdAt: '2026-01-05T10:00:00.000Z' })
    server.use(
      http.get('*/v1/steuerjahre/2026/bestaetigung', () => HttpResponse.json({ annexes: [{ annex: 'anlageR', unconfirmed: 1, values: [] }], tasks: [task('a'), task('b')] })),
    )
    renderCockpit()

    expect(await screen.findByText('2 Aufgaben von deinem Assistenten')).toBeTruthy()
    expect(screen.getByText('Anlage R · 1 Wert unbestätigt')).toBeTruthy()
  })
})

describe('CockpitScreen — Formular-Ausdruck entry (ADR-0050)', () => {
  it('opens the Ausdruck for the year shown', async () => {
    mockCockpit(LOADED_SUMMARY)
    const onOpenPrintout = vi.fn()
    renderCockpit({ onOpenPrintout })
    fireEvent.click(await screen.findByTestId('cockpit-ausdruck'))
    expect(onOpenPrintout).toHaveBeenCalledWith(TAX_YEAR)
  })
})

describe('CockpitScreen — ways in', () => {
  it('opens Kinder screen when clicked', async () => {
    mockCockpit(LOADED_SUMMARY)
    const onOpenKinder = vi.fn()
    renderCockpit({ onOpenKinder })
    fireEvent.click(await screen.findByTestId('cockpit-kinder'))
    expect(onOpenKinder).toHaveBeenCalled()
  })

  describe('"Mit Konto weitermachen" — the way back into the path once the three questions are answered (guest)', () => {
    it.each([
      [{ job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein' }, 'Grenzgänger CH', 'ch'],
      [{ job: 'Rente', ausland: 'Nein', kinder: 'Nein' }, 'Rente', 'rente'],
      [{ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein' }, 'Angestellte', 'angestellte'],
    ] as const)('leads %o into the %s path for guests', async (answers, label, path) => {
      mockCockpit({ ...LOADED_SUMMARY, openItems: 0 })
      mockInterview(answers)
      const onContinuePath = vi.fn()
      renderCockpit({ isSignedIn: false, onContinuePath })

      expect(await screen.findByText(`Mit Konto weitermachen · ${label}`)).toBeTruthy()
      fireEvent.click(screen.getByTestId('cockpit-weiter'))

      expect(onContinuePath).toHaveBeenCalledWith(path)
    })

    it('offers it from the empty state too for guests', async () => {
      mockCockpit(null)
      mockInterview({ job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein' })
      renderCockpit({ isSignedIn: false, onContinuePath: () => {} })

      expect(await screen.findByText('Mit Konto weitermachen · Grenzgänger CH')).toBeTruthy()
    })

    it('stays hidden while the three questions are not answered yet', async () => {
      mockCockpit(LOADED_SUMMARY)
      mockInterview({ job: 'Angestellt' }, false)
      renderCockpit({ isSignedIn: false, onContinuePath: () => {} })

      await screen.findByText('Fragen beantworten')

      expect(screen.queryByText(/Mit Konto weitermachen/)).toBeNull()
    })
  })

  describe('Hub-Cockpit tiles & Nächster Schritt (§ 2.2–2.4)', () => {
    it('renders visible tiles with statuses and next-step CTA for signed-in users once interview is done', async () => {
      mockCockpit(LOADED_SUMMARY)
      mockInterview({
        job: 'Angestellt',
        ausland: 'Nein',
        kinder: 'Nein',
        familienstand: 'Ledig',
        dhf: 'Ja',
        'dhf-miete': 'spaeter',
        umzug: 'Nein',
        abfindung: 'Nein',
        lohnersatz: 'Nein',
        nebenjob: 'Nein',
      })
      server.use(
        http.get(`*/v1/steuerjahre/${TAX_YEAR}/lstb`, () =>
          HttpResponse.json({
            bruttoarbeitslohn: { kind: 'erfasst', value: 50000 },
            lohnsteuer: { kind: 'erfasst', value: 8000 },
            sozialversicherung: { kind: 'erfasst', value: 10000 },
            state: { kind: 'vollstaendig', bruttoarbeitslohn: 50000, lohnsteuer: 8000, sozialversicherung: 10000 },
          }),
        ),
      )
      const onOpenTile = vi.fn()
      renderCockpit({ isSignedIn: true, onOpenTile })

      expect((await screen.findByTestId('cockpit-kachel-lstb-status')).getAttribute('aria-label')).toBe('Erledigt')
      // The progress bar has a name of its own (WCAG 4.1.2, axe aria-progressbar-name).
      const label = screen.getByTestId('cockpit-fortschritt').getAttribute('aria-label')
      expect(label).toMatch(/^Interview · \d+ von \d+ Schritten erledigt$/)
      expect(screen.getByTestId('cockpit-fortschritt-text').textContent).toBe(label)
      // With the steps known, the progress line is the only count of what is left.
      expect(screen.queryByText(/Fragen? offen/)).toBeNull()
      expect(screen.getByTestId('cockpit-kachel-lebenslagen-status').textContent).toBe('Betrag offen')
      expect(screen.getByTestId('cockpit-kachel-einkuenfte-status').getAttribute('aria-label')).toBe('Offen')

      const nextButton = await screen.findByTestId('cockpit-weiter')
      expect(screen.getByTestId('cockpit-task').textContent).toContain('Weitere Einkünfte')
      expect(nextButton.getAttribute('aria-label')).toBe('Weiter: Weitere Einkünfte')
      await act(async () => {})
      fireEvent.click(nextButton)
      expect(onOpenTile).toHaveBeenCalledWith(expect.objectContaining({ id: 'einkuenfte' }), false)

      fireEvent.click(screen.getByTestId('cockpit-kachel-lebenslagen'))
      expect(onOpenTile).toHaveBeenCalledWith(expect.objectContaining({ id: 'lebenslagen' }), true)
    })

    it.each([[false, false], [true, false], [true, true]])('points at missing master data with deferred amounts %s and a review %s', async (deferred, review) => {
      mockCockpit(review ? LOADED_SUMMARY : null)
      if (review) server.use(http.get(`*/v1/steuerjahre/${TAX_YEAR}/vermietung`, () => HttpResponse.json({
        properties: [{ id: 'one', mieteinnahmen: { kind: 'unklar' } }], status: { kind: 'offen' },
      })))
      mockInterview({
        job: 'Rente', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig', einkuenfte: 'Nein', spenden: 'Nein', 'kv-pv': 'Nein', riester: 'Nein',
        ...Object.fromEntries(STROM_TOPICS.map((topic) => [topic.id, 'Nein'])),
        ...(deferred ? { spenden: 'Ja', 'spenden-betrag': 'spaeter' } : {}),
      })
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json({ missing: ['strasse', 'iban'], familienstand: 'ledig' })),
        http.get(`*/v1/steuerjahre/${TAX_YEAR}/rente`, () =>
          HttpResponse.json({
            kind: 'GesetzlicheRente',
            jahresbetrag: { kind: 'erfasst', value: 18000 },
            rentenbeginnJahr: { kind: 'erfasst', value: 2020 },
            alterBeiRentenbeginn: { kind: 'offen' },
            items: [],
            status: { kind: 'bestimmt', einnahmen: 14400, vorsorgeaufwand: 0, anrechnung: 0 },
          }),
        ),
      )
      const onOpenMasterData = vi.fn()
      const onOpenStrom = vi.fn()
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn(), onOpenSubmission: vi.fn(), onOpenMasterData, onOpenStrom })

      if (review) await screen.findByTestId('cockpit-review-now')
      await waitFor(() => expect(screen.getByTestId('cockpit-task').textContent).toContain('2 fehlen'))
      expect(screen.getByTestId('cockpit-task').textContent).not.toContain('Abgabe vorbereiten')
      if (deferred) {
        fireEvent.click(screen.getByTestId('cockpit-vertagt'))
        expect(onOpenStrom).toHaveBeenCalledWith({ kind: 'thema', id: 'spenden' })
      }
      await act(async () => {})
      fireEvent.click(screen.getByTestId('cockpit-weiter'))
      expect(onOpenMasterData).toHaveBeenCalled()
    })

    it('renders tiles in empty state too and points cockpit-weiter to Abgabe vorbereiten when all path tiles are erledigt', async () => {
      mockCockpit(null)
      mockInterview({
        job: 'Rente',
        ausland: 'Nein',
        kinder: 'Nein',
        familienstand: 'Ledig',
        einkuenfte: 'Nein',
        spenden: 'Nein',
        'kv-pv': 'Nein',
        riester: 'Nein',
      })
      server.use(
        http.get(`*/v1/steuerjahre/${TAX_YEAR}/rente`, () =>
          HttpResponse.json({
            kind: 'GesetzlicheRente',
            jahresbetrag: { kind: 'erfasst', value: 18000 },
            rentenbeginnJahr: { kind: 'erfasst', value: 2020 },
            alterBeiRentenbeginn: { kind: 'offen' },
            items: [],
            status: { kind: 'bestimmt', einnahmen: 14400, vorsorgeaufwand: 0, anrechnung: 0 },
          }),
        ),
      )
      const onOpenSubmission = vi.fn()
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn(), onOpenSubmission })

      await waitFor(() => {
        expect(screen.getByTestId('cockpit-kachel-rente-status').getAttribute('aria-label')).toBe('Erledigt')
        expect(screen.getByTestId('cockpit-kachel-einkuenfte-status').getAttribute('aria-label')).toBe('Erledigt')
        expect(screen.getByTestId('cockpit-kachel-sonderausgaben-status').getAttribute('aria-label')).toBe('Erledigt')
        expect(screen.getByTestId('cockpit-task').textContent).toContain('Abgabe vorbereiten')
      })
      expect(screen.queryByTestId('cockpit-kachel-lstb')).toBeNull()
      expect(screen.queryByTestId('cockpit-kachel-arbeitsweg')).toBeNull()

      await act(async () => {})
      fireEvent.click(screen.getByTestId('cockpit-weiter'))
      expect(onOpenSubmission).toHaveBeenCalledWith(TAX_YEAR)
    })

    it('renders the wide cockpit-abgabe-vorbereiten tile and opens Submission on press (§ 3.4)', async () => {
      mockCockpit(LOADED_SUMMARY)
      mockInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
      const onOpenSubmission = vi.fn()
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn(), onOpenSubmission })

      const subTile = await screen.findByTestId('cockpit-abgabe-vorbereiten')
      expect(subTile.textContent).toContain('Abgabe vorbereiten')
      // K2: the notice at the top says when filing opens; the entry does not repeat it, nor the steps left.
      expect(subTile.textContent).toBe('Abgabe vorbereiten')
      expect(screen.getByTestId('cockpit-laufendes-jahr').textContent).toContain('ab Januar 2027')
      fireEvent.click(subTile)
      expect(onOpenSubmission).toHaveBeenCalledWith(TAX_YEAR)
    })

    it('keeps „Weitere Themen“ open when the first figures arrive after the user opened it', async () => {
      // Without figures the cockpit is the empty layout, with them the loaded one: the tiles are mounted anew.
      // What the user opened must survive that, or the section closes under their finger (seen in the
      // navigation budget gate, scenario 05: the click was answered, then undone by the arriving summary).
      let calls = 0
      server.use(
        http.get(COCKPIT_URL, () => {
          calls += 1
          return HttpResponse.json(calls === 1 ? null : LOADED_SUMMARY, { status: 200 })
        }),
      )
      server.use(http.get(`*/v1/steuerjahre/${TAX_YEAR}/steuerschaetzung`, () => HttpResponse.json({ kind: 'offen', missing: ['lstb'] })))
      mockInterview({ job: 'Angestellt', ausland: 'Nein', kinder: '1 Kind', familienstand: 'Ledig' })
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn() })

      fireEvent.click(await screen.findByTestId('cockpit-weitere-themen'))
      expect(screen.getByTestId('cockpit-kachel-kapital')).toBeTruthy()

      regainFocus()

      await screen.findByText('Erfasstes Einkommen')
      expect(screen.getByTestId('cockpit-kachel-kapital')).toBeTruthy()
    })

    it('does not repeat topics as buttons once the tiles show them', async () => {
      mockCockpit(LOADED_SUMMARY)
      mockInterview({ job: 'Angestellt', ausland: 'Nein', kinder: '1 Kind', familienstand: 'Ledig' })
      const onOpenOfficialForm = vi.fn()
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn(), onOpenKinder: vi.fn(), onOpenPrintout: vi.fn(), onOpenOfficialForm })

      expect(await screen.findByTestId('cockpit-kachel-kinder')).toBeTruthy()
      // Kapital and Vermietung are not this persona's tiles: they sit under „Weitere Themen“ instead.
      expect(screen.getByTestId('cockpit-weitere-themen')).toBeTruthy()
      expect(screen.queryByTestId('cockpit-kapital')).toBeNull()
      expect(screen.queryByTestId('cockpit-vermietung')).toBeNull()
      expect(screen.queryByTestId('cockpit-kinder')).toBeNull()
      expect(screen.getByTestId('cockpit-bescheid')).toBeTruthy()
      expect(screen.getByTestId('cockpit-ausdruck')).toBeTruthy()
      expect(screen.getByTestId('cockpit-formular').textContent).toContain('Vordruck')
      expect(screen.getByTestId('cockpit-formular').getAttribute('aria-label')).toContain('Amtlicher Vordruck')
      fireEvent.click(screen.getByTestId('cockpit-formular'))
      expect(onOpenOfficialForm).toHaveBeenCalledWith(TAX_YEAR)
    })

    it('renders red blocker hint for conflicts and warning hint for notices without conflicts (§ 3.3)', async () => {
      mockCockpit(LOADED_SUMMARY)
      mockInterview({
        job: 'Angestellt',
        ausland: 'Nein',
        kinder: 'Nein',
        familienstand: 'Ledig',
        dhf: 'Ja',
        'dhf-miete': 'spaeter',
        umzug: 'Nein',
        abfindung: 'Nein',
        lohnersatz: 'Nein',
        nebenjob: 'Nein',
      })
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn() })

      const lstbHint = await screen.findByTestId('cockpit-kachel-lstb-hinweis')
      expect(lstbHint.textContent).toBe('Muss vor der Abgabe geklärt werden')

      const lifeHint = screen.getByTestId('cockpit-kachel-lebenslagen-hinweis')
      expect(lifeHint.textContent).toBe('Bitte prüfen')

      expect(getComputedStyle(lstbHint).color).not.toBe(getComputedStyle(lifeHint).color)
      expect(screen.queryByTestId('cockpit-kachel-sonderausgaben-hinweis')).toBeNull()
    })

    it('shows blocker hint on einkuenfte tile for gated income category (§ 3.3)', async () => {
      mockCockpit(LOADED_SUMMARY)
      mockInterview({
        job: 'Angestellt',
        ausland: 'Nein',
        kinder: 'Nein',
        familienstand: 'Ledig',
        einkuenfte: 'Kapitalerträge',
        'kap-depot': 'Krypto',
        'kap-gate': 'Ja',
      })
      renderCockpit({ isSignedIn: true, onOpenTile: vi.fn() })

      const incomeHint = await screen.findByTestId('cockpit-kachel-einkuenfte-hinweis')
      expect(incomeHint.textContent).toBe('Muss vor der Abgabe geklärt werden')
    })
  })
})

describe('CockpitScreen — the chosen tax year belongs to the whole app', () => {
  it('reports a year change so every following screen works on the same year', async () => {
    mockCockpit(LOADED_SUMMARY)
    const onYearChange = vi.fn()
    renderCockpit({ onYearChange })
    await screen.findByText('Erfasstes Einkommen')

    fireEvent.click(screen.getByTestId('cockpit-year'))
    fireEvent.click(screen.getByTestId('jahr-2025'))

    expect(onYearChange).toHaveBeenCalledWith(2025)
  })

  it('opens on the year it is given, not on the current one', async () => {
    let loaded2025 = 0
    server.use(
      http.get('*/v1/steuerjahre/2025/cockpit', () => {
        loaded2025 += 1
        return HttpResponse.json(LOADED_SUMMARY, { status: 200 })
      }),
    )
    renderCockpit({ taxYear: 2025 })

    await screen.findByText('Erfasstes Einkommen')

    expect(loaded2025).toBe(1)
  })
})

describe('CockpitScreen — the personal details the return needs, asked early', () => {
  it('opens the print check when only profile details remain', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ missing: [], requiredCount: 9 })),
      http.get('*/v1/steuerjahre/:jahr/ausdruck/pruefung', () => HttpResponse.json({ missing: ['steuerId', 'vorname'], missingChildFields: [], hints: [] })),
    )
    const review = vi.fn()
    renderCockpit({ isSignedIn: true, onOpenSubmission: review, onOpenMasterData: vi.fn() })
    fireEvent.click(await screen.findByRole('button', { name: 'Angaben für die Erklärung ergänzen · 2 Angaben fehlen für den Ausdruck' }))
    expect(review).toHaveBeenCalledWith(TAX_YEAR)
  })

  it('keeps the form reachable when the print check also reports profile fields', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ missing: ['iban'], requiredCount: 9 })),
      http.get('*/v1/steuerjahre/:jahr/ausdruck/pruefung', () => HttpResponse.json({ missing: ['steuerId', 'iban'], missingChildFields: [], hints: [] })),
    )
    const open = vi.fn()
    renderCockpit({ isSignedIn: true, onOpenSubmission: vi.fn(), onOpenMasterData: open })
    fireEvent.click(await screen.findByRole('button', { name: 'Angaben für die Erklärung ergänzen · 2 Angaben fehlen für den Ausdruck' }))
    expect(open).toHaveBeenCalledOnce()
  })

  it('shows the number of missing details on the symbol and opens them', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ missing: ['geburtsdatum', 'iban', 'finanzamt'], requiredCount: 9 })))
    const onOpenMasterData = vi.fn()
    renderCockpit({ onOpenMasterData })

    const badge = await screen.findByRole('button', { name: 'Angaben für die Erklärung ergänzen · 3 Angaben fehlen' })
    expect(screen.getByTestId('cockpit-stammdaten-anzahl').textContent).toBe('3')
    // the number says what it counts
    expect(badge.textContent).toBe('3 Angaben fehlen')
    fireEvent.click(badge)
    expect(onOpenMasterData).toHaveBeenCalledOnce()
  })

  it.each([
    [['iban'], 'Angaben für die Erklärung ergänzen · 1 Angabe fehlt'],
    [['iban', 'finanzamt'], 'Angaben für die Erklärung ergänzen · 2 Angaben fehlen'],
    [[], 'Angaben für die Erklärung vollständig · 0 fertig'],
  ])('names the symbol with the words it shows (WCAG 2.5.3) for %j', async (missing, name) => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ missing, requiredCount: 9 })))
    renderCockpit({ onOpenMasterData: vi.fn() })

    const badge = await screen.findByRole('button', { name })
    // what is visible, read as one text, stands in the name word for word
    expect(name.endsWith(badge.textContent ?? '')).toBe(true)
    expect(badge.textContent).toMatch(/^(0 fertig|1 Angabe fehlt|\d+ Angaben fehlen)$/)
  })

  it('shows a lime 0 once every detail is there and keeps the way back to the details', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ missing: [] })))
    const onOpenMasterData = vi.fn()
    renderCockpit({ onOpenMasterData })

    const badge = await screen.findByRole('button', { name: 'Angaben für die Erklärung vollständig · 0 fertig' })
    const count = screen.getByTestId('cockpit-stammdaten-anzahl')
    expect(count.textContent).toBe('0')
    // not the colour alone: the word says it too
    expect(badge.textContent).toBe('0 fertig')
    expect(getComputedStyle(count.parentElement as HTMLElement).backgroundColor).toBe('rgb(201, 242, 41)')
    fireEvent.click(badge)
    expect(onOpenMasterData).toHaveBeenCalledOnce()
  })

  it('shows no number when the missing details could not be read, never a 0', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({}, { status: 500 })))
    renderCockpit({ onOpenMasterData: () => undefined })

    expect(await screen.findByRole('button', { name: 'Angaben für die Erklärung & Partner' })).toBeTruthy()
    expect(screen.queryByTestId('cockpit-stammdaten-anzahl')).toBeNull()
    expect(screen.getByTestId('cockpit-stammdaten').textContent).toBe('Angaben')
  })
})

describe('CockpitScreen — die voraussichtliche Erstattung als ehrliche Spanne (ADR-015)', () => {
  const ESTIMATE_URL = `*/v1/steuerjahre/${TAX_YEAR}/steuerschaetzung`

  it('shows the expected refund as a range', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'spanne', result: { from: 312, to: 455 }, churchTaxOpen: false })))
    renderCockpit()

    // UX review H1: the refund is the hero's headline — label and figure, the income below it.
    expect(await screen.findByText('Voraussichtliche Erstattung')).toBeTruthy()
    expect(screen.getByTestId('cockpit-erstattung').textContent).toMatch(/312\s*–\s*455\s*€/)
    expect(screen.queryByText('Die Erstattung rechnen wir in einem späteren Schritt.')).toBeNull()
  })

  it('shows a range without width as one figure, not as "31.192 – 31.192 €"', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'spanne', result: { from: -31192, to: -31192 }, churchTaxOpen: false })))
    renderCockpit()

    expect(await screen.findByText('Voraussichtliche Nachzahlung')).toBeTruthy()
    expect(screen.getByTestId('cockpit-erstattung-betrag').textContent).toMatch(/^31\.192\s*€$/)
  })

  it('tells a married person to set up the joint return instead of estimating them as single (ADR-0054)', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'offen', missing: ['veranlagungsart'] })))
    renderCockpit()
    expect(await screen.findByText(/Wählt in „Angaben für die Erklärung“/)).toBeTruthy()
  })

  it('names a back-payment as such, never as a negative refund', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'spanne', result: { from: -21200, to: -20400 }, churchTaxOpen: true })))
    renderCockpit()

    expect(await screen.findByText('Voraussichtliche Nachzahlung')).toBeTruthy()
    expect(screen.getByTestId('cockpit-erstattung').textContent).toMatch(/20\.400\s*–\s*21\.200\s*€/)
    // one short line says it; the sentence folds out on a tap
    expect(screen.queryByText('Kirchensteuer ist in der Schätzung noch nicht enthalten.')).toBeNull()
    fireEvent.click(screen.getByText('Kirchensteuer noch nicht eingerechnet'))
    expect(screen.getByText('Kirchensteuer ist in der Schätzung noch nicht enthalten.')).toBeTruthy()
  })

  it('says why the church tax is open and what to enter (#450 6F)', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get(ESTIMATE_URL, () =>
        HttpResponse.json({ kind: 'spanne', result: { from: 300, to: 400 }, churchTaxOpen: true, churchTax: { kind: 'offen', reason: 'einbehalt-fehlt' } }),
      ),
    )
    renderCockpit()

    fireEvent.click(await screen.findByTestId('cockpit-kirchensteuer-hinweis'))
    expect(
      await screen.findByText('Kirchensteuer offen: Trag die einbehaltene Kirchensteuer (Zeile 6) aus der Lohnsteuerbescheinigung ein.'),
    ).toBeTruthy()
  })

  it('no hint once the church tax is part of the estimate, unless the church could cap it on application', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(
      http.get(ESTIMATE_URL, () =>
        HttpResponse.json({
          kind: 'spanne',
          result: { from: 300, to: 400 },
          churchTaxOpen: false,
          churchTax: { kind: 'spanne', due: { from: 900, to: 950 }, withheld: 1000, capOnApplication: true },
        }),
      ),
    )
    renderCockpit()

    expect(await screen.findByText('Bei hohem Einkommen kann deine Kirche die Kirchensteuer auf Antrag kappen.')).toBeTruthy()
    expect(screen.queryByText('Kirchensteuer ist in der Schätzung noch nicht enthalten.')).toBeNull()
  })

  it('says how many details the estimate still needs', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'offen', missing: ['lohnsteuer', 'sozialversicherung'] })))
    renderCockpit()

    expect(await screen.findByText('Für die Schätzung fehlen noch 2 Angaben.')).toBeTruthy()
  })

  it('is honest when it cannot estimate yet', async () => {
    mockCockpit(LOADED_SUMMARY)
    server.use(http.get(ESTIMATE_URL, () => HttpResponse.json({ kind: 'nicht-moeglich', reason: 'verheiratet' })))
    renderCockpit()

    expect(await screen.findByText('Für Verheiratete rechnen wir die Erstattung noch nicht.')).toBeTruthy()
  })
})

describe('CockpitScreen — the running year is a prepare mode (K2)', () => {
  it('marks the running year in the year pills', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    await screen.findByText('Erfasstes Einkommen')
    fireEvent.click(screen.getByTestId('cockpit-year'))
    expect(screen.getByTestId('jahr-2026').textContent).toContain('2026 · läuft')
    expect(screen.getByTestId('jahr-2025').textContent).toBe('2025')
  })

  it('shows a calm prepare banner when the running year is selected', async () => {
    mockCockpit(LOADED_SUMMARY)
    renderCockpit()

    expect(await screen.findByTestId('cockpit-laufendes-jahr')).toBeTruthy()
    expect(
      screen.getByText('2026 läuft noch. Sammle Belege und Homeoffice-Tage — abgeben kannst du ab Januar 2027.'),
    ).toBeTruthy()
  })

  it('shows no prepare banner for a completed year', async () => {
    server.use(
      http.get('*/v1/steuerjahre/2025/cockpit', () =>
        HttpResponse.json({ taxYear: 2025, status: { kind: 'bestimmt', value: 42000 }, openItems: 0 }),
      ),
    )
    renderCockpit({ taxYear: 2025 })

    expect(await screen.findByText('42.000 €')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-laufendes-jahr')).toBeNull()
  })
})

it.each([false, true])('puts the filing first and keeps withdrawal feedback even when reading the return (%s)', async (reading) => {
  const year = 2025
  let withdrawn = false
  server.use(http.delete('*/v1/steuerjahre/2025/abgabe', () => {
    withdrawn = true
    return new HttpResponse(null, { status: 204 })
  }))
  server.use(
    http.get(`*/v1/steuerjahre/${year}/steuerschaetzung`, () => HttpResponse.json({ kind: 'offen', missing: [] })),
    http.get(`*/v1/steuerjahre/${year}/cockpit`, () => HttpResponse.json({
      ...LOADED_SUMMARY, taxYear: year, submission: withdrawn ? null : { status: 'eingereicht', submittedOn: '2026-03-10', withdrawable: true, versionId: 'test-1' },
    })),
    http.get(`*/v1/steuerjahre/${year}/interview`, () => HttpResponse.json({ answers: { job: 'Angestellt' }, nextStep: { kind: 'done' }, openItems: 0 })),
  )
  renderWithQuery(<CockpitScreen taxYear={year} isSignedIn onOpenInterview={() => {}} onOpenPrintout={() => {}} />)
  const marker = await screen.findByTestId('cockpit-abgabe-marke-stand')
  const amount = await screen.findByTestId('cockpit-einkommen')
  expect(screen.queryByTestId('cockpit-abgabe-vorbereiten')).toBeNull()
  expect(screen.queryByTestId('cockpit-task')).toBeNull()
  expect(screen.queryByTestId(/^fristen-banner-/)).toBeNull()
  expect(marker.compareDocumentPosition(amount) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  if (reading) {
    fireEvent.click(await screen.findByTestId('cockpit-read'))
    expect(await screen.findByTestId('cockpit-reading')).toBeTruthy()
  }
  fireEvent.click(screen.getByTestId('cockpit-abgabe-zuruecknehmen'))
  confirmAction('submissionWithdraw')
  await waitFor(() => expect(screen.queryByTestId('cockpit-abgabe-marke-stand')).toBeNull())
  expect((await screen.findByTestId('cockpit-abgabe-marke-status')).textContent).toContain('zurückgenommen')
  expect(screen.getByTestId('cockpit-abgabe-datum')).toBeTruthy()
})

it('treats a filing elsewhere as submitted only for its own year, without implying an assessment', async () => {
  server.use(
    http.get('*/v1/steuerjahre/2024/cockpit', () => HttpResponse.json(null)),
    http.get('*/v1/verlauf', () => HttpResponse.json({ list: [
      { year: 2025, kind: 'bescheid' }, { year: 2024, kind: 'offen', withoutAssessment: true, filedElsewhere: { answer: 'ja' } },
    ] })),
  )
  renderCockpit({ taxYear: 2024, isSignedIn: true })
  expect((await screen.findByTestId('cockpit-eingereicht-stand')).textContent).toContain('2024')
  expect(screen.queryByTestId('cockpit-bescheid-stand')).toBeNull()
  expect(screen.queryByTestId('cockpit-interview')).toBeNull()
  expect(screen.queryByTestId('cockpit-abgabe-vorbereiten')).toBeNull()
})

it('uses the year with an assessment from history in place of a general filing prompt', async () => {
  server.use(
    http.get('*/v1/steuerjahre/2024/cockpit', () => HttpResponse.json({ ...LOADED_SUMMARY, taxYear: 2024 })),
    http.get('*/v1/verlauf', () => HttpResponse.json({ list: [{ year: 2024, kind: 'eckjahr' }] })),
  )
  renderCockpit({ taxYear: 2024, isSignedIn: true })
  expect((await screen.findByTestId('cockpit-bescheid-stand')).textContent).toContain('2024')
})
