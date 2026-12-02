// Fristen-Banner (REQ-027, ticket 10.7; H5 of the 2026-11 UX review) — the Warnmodus renders a
// SOBER banner (Produkt-ADR-023: what happened, what to do, no punchline, never blaming the user),
// NEVER a tax status (ADR-0039: the missed frist stays `entwurf` + banner; `stufe: 'keine'` renders
// nothing). The dates come from the server (GET .../fristen) — the client clock plays no role. Whether
// the deadline binds at all comes from the interview answers (Pflicht- vs. Antragsveranlagung).
import { describe, it, expect } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { ThemeProvider } from '@steuereule/ui'
import { http, HttpResponse } from 'msw'
import type { Answers, FilingObligationFacts } from '@steuereule/core'
import { createAppI18n } from '../../i18n/app-i18n'
import { DeadlinesBanner, Banner } from './DeadlinesBanner'
import { server } from '../../../test/test-msw-server'
import { useDeadlinesControllerGetDeadlines, type DeadlinesResponseDto } from '@steuereule/api-client'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2025
const DEADLINES_URL = `*/v1/steuerjahre/${TAX_YEAR}/fristen`

const MANDATORY: Answers = { job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein', familienstand: 'Ledig' }
const VOLUNTARY: Answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }

/**
 * What the deadline query has loaded, shown next to the banner. It observes the same query, so it shows the
 * level in the render in which the banner has it: the anchor for a test that the banner then shows nothing.
 */
function LoadedLevel() {
  const query = useDeadlinesControllerGetDeadlines(TAX_YEAR)
  return query.data ? <span data-testid="fristen-stufe">{query.data.data.level}</span> : null
}

function renderBanner(answers: Answers | null) {
  return renderWithQuery(
    <>
      <DeadlinesBanner taxYear={TAX_YEAR} answers={answers} />
      <LoadedLevel />
    </>,
  )
}

function renderPure(dto: DeadlinesResponseDto, answers: Answers, facts: FilingObligationFacts = {}) {
  const i18n = createAppI18n('de')
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider mode="light">
        <Banner dto={dto} taxYear={TAX_YEAR} answers={answers} facts={facts} />
      </ThemeProvider>
    </I18nextProvider>,
  )
}

const SURCHARGE = { minimumRateEur: 25, percentPerMonth: 0.25 }

const WARNING: DeadlinesResponseDto = {
  filingDeadline: '2026-07-31',
  today: '2026-06-01',
  level: 'warnung',
  remainingDays: 60,
  lateFilingSurcharge: SURCHARGE,
}

// 14.11.2026: past the deadline, still within the 14 months of § 152 Abs. 2 Nr. 1 AO.
const EXPIRED: DeadlinesResponseDto = {
  filingDeadline: '2026-07-31',
  today: '2026-11-14',
  level: 'abgelaufen',
  remainingDays: -106,
  lateFilingSurcharge: SURCHARGE,
}

// 01.03.2027: the 14 months are over, the surcharge is mandatory.
const EXPIRED_MANDATORY: DeadlinesResponseDto = { ...EXPIRED, today: '2027-03-01', remainingDays: -213 }

describe('DeadlinesBanner (wired)', () => {
  it('renders nothing at stufe keine — the honest absence, not a permanent banner', async () => {
    let served = 0
    server.use(
      http.get(DEADLINES_URL, () => {
        served += 1
        return HttpResponse.json({ ...WARNING, level: 'keine', remainingDays: 279, today: '2025-10-25' }, { status: 200 })
      }),
    )
    const { container } = renderBanner(MANDATORY)

    // The banner is empty while it loads as well: the absence counts only once the answer is on the screen.
    await waitFor(() => expect(served).toBe(1))
    expect((await screen.findByTestId('fristen-stufe')).textContent).toBe('keine')
    expect(container.querySelector('[data-testid^="fristen-"]:not([data-testid="fristen-stufe"])')).toBeNull()
  })

  it('renders nothing while the answers are not known yet', async () => {
    let served = 0
    server.use(
      http.get(DEADLINES_URL, () => {
        served += 1
        return HttpResponse.json(EXPIRED, { status: 200 })
      }),
    )
    const { container } = renderBanner(null)

    await waitFor(() => expect(served).toBe(1))
    expect((await screen.findByTestId('fristen-stufe')).textContent).toBe('abgelaufen')
    expect(container.querySelector('[data-testid^="fristen-"]:not([data-testid="fristen-stufe"])')).toBeNull()
  })

  it('says that the deadline did not load instead of leaving the place empty, and shows it after a retry', async () => {
    let served = 0
    server.use(
      http.get(DEADLINES_URL, () => {
        served += 1
        return served === 1 ? HttpResponse.json({}, { status: 500 }) : HttpResponse.json(WARNING, { status: 200 })
      }),
    )
    renderBanner(MANDATORY)

    const failure = await screen.findByTestId('fristen-ladefehler')
    expect(within(failure).getByRole('alert').textContent).toBe('Deine Abgabefrist konnte nicht geladen werden. Bei uns ist gerade etwas schiefgelaufen. Versuch es gleich noch mal.')
    expect(screen.queryByTestId('fristen-banner-warnung')).toBeNull()

    fireEvent.click(screen.getByTestId('fristen-ladefehler-erneut'))

    expect(await screen.findByTestId('fristen-banner-warnung')).toBeTruthy()
    expect(screen.getByText(/Abgabefrist: 31\.07\.2026 \(noch 60 Tage\)/)).toBeTruthy()
    expect(screen.queryByTestId('fristen-ladefehler')).toBeNull()
    expect(served).toBe(2)
  })

  it('before any answer: the date in one line, never the surcharge alarm', async () => {
    server.use(http.get(DEADLINES_URL, () => HttpResponse.json(EXPIRED, { status: 200 })))
    renderBanner({})

    const line = await screen.findByTestId('fristen-banner-unklar')
    expect(line.textContent).toBe('Abgabefrist 31.07.2026, falls du abgeben musst')
    expect(line.getAttribute('role')).toBeNull()
    expect(screen.queryByText(/Verspätungszuschlag/)).toBeNull()
  })
})

describe('Banner (pure presentational)', () => {
  it('pflicht before the deadline: the existing sober reminder', () => {
    renderPure(WARNING, MANDATORY)
    expect(screen.getByTestId('fristen-banner-warnung')).toBeTruthy()
    expect(screen.getByText(/Abgabefrist: 31\.07\.2026 \(noch 60 Tage\)/)).toBeTruthy()
  })

  it('pflicht, deadline passed but within 14 months: the surcharge is at the tax office’s discretion', () => {
    renderPure(EXPIRED, MANDATORY)
    expect(screen.getByTestId('fristen-banner-abgelaufen')).toBeTruthy()
    expect(
      screen.getByText(
        'Die Frist 31.07.2026 ist vorbei. Das Finanzamt kann einen Verspätungszuschlag festsetzen — ab dem 01.03.2027 muss es das (mindestens 25 € je angefangenem Monat).',
      ),
    ).toBeTruthy()
  })

  it('pflicht after the 14-month mark: the mandatory wording', () => {
    renderPure(EXPIRED_MANDATORY, MANDATORY)
    expect(screen.getByTestId('fristen-banner-zuschlag')).toBeTruthy()
    expect(screen.getByText(/um 213 Tage überschritten/)).toBeTruthy()
    expect(screen.getByText(/Seit dem 01\.03\.2027 muss das Finanzamt/)).toBeTruthy()
  })

  // #650: a recorded Freibetrag of § 39a EStG makes the return mandatory (§ 46 Abs. 2 Nr. 4 EStG), and the
  // banner says it, even for answers that alone would leave it voluntary.
  it('pflicht with a recorded Freibetrag: the deadline binds an otherwise voluntary employee', () => {
    renderPure(WARNING, VOLUNTARY, { wageTaxAllowance: { mandatoryFiling: 'ja' } })
    expect(screen.getByTestId('fristen-banner-warnung')).toBeTruthy()
    expect(screen.queryByTestId('fristen-banner-freiwillig')).toBeNull()
  })

  it('unklar when it is not known whether the Freibetrag obliges', () => {
    renderPure(WARNING, VOLUNTARY, { wageTaxAllowance: { mandatoryFiling: 'unklar' } })
    expect(screen.getByTestId('fristen-banner-unklar')).toBeTruthy()
  })

  it('freiwillig: calm, four years, no surcharge', () => {
    renderPure(EXPIRED, VOLUNTARY)
    expect(screen.getByTestId('fristen-banner-freiwillig')).toBeTruthy()
    expect(
      screen.getByText(
        'Freiwillige Erklärung: Du hast Zeit bis 31.12.2029 (31.12. des vierten Folgejahres). Je früher, desto früher kommt die Erstattung.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/Verspätungszuschlag/)).toBeNull()
  })

  it('offers the calendar entry for a deadline that lies ahead, on the day of the deadline', () => {
    renderPure(WARNING, MANDATORY)
    expect(screen.getByTestId('fristen-kalender').getAttribute('aria-label')).toBe('Abgabefrist Steuererklärung 2025 in den Kalender eintragen')
  })

  it('offers it for the voluntary deadline and before any obligation is known, while the day lies ahead', () => {
    const first = renderPure(EXPIRED, VOLUNTARY)
    expect(screen.getByTestId('fristen-kalender').getAttribute('aria-label')).toBe('Letzter Tag für die freiwillige Steuererklärung 2025 in den Kalender eintragen')
    first.unmount()
    renderPure(WARNING, { ...VOLUNTARY, familienstand: 'Verheiratet' })
    expect(screen.getByTestId('fristen-kalender')).toBeTruthy()
  })

  it('offers no calendar entry for a deadline that has passed', () => {
    for (const [dto, answers] of [[EXPIRED, MANDATORY], [EXPIRED_MANDATORY, MANDATORY], [EXPIRED, { ...VOLUNTARY, familienstand: 'Verheiratet' }]] as const) {
      const view = renderPure(dto, answers)
      expect(screen.queryByTestId('fristen-kalender')).toBeNull()
      view.unmount()
    }
  })

  it('unklar (e.g. married): the date alone, in one line', () => {
    renderPure(EXPIRED, { ...VOLUNTARY, familienstand: 'Verheiratet' })
    expect(screen.getByTestId('fristen-banner-unklar').textContent).toBe('Abgabefrist 31.07.2026, falls du abgeben musst')
    expect(screen.queryByText(/Verspätungszuschlag/)).toBeNull()
  })
})
