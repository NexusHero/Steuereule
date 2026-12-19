import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { NavigationContainer } from '@react-navigation/native'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { ShellStateProvider } from '../../navigation/ShellState'
import { CockpitStack } from '../../navigation/CockpitStack'
import { linking } from '../../navigation/linking'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { createAppAuthClient } from '../../auth/auth-client'
import { CockpitScreen, type CockpitScreenProps } from './CockpitScreen'
import { renderWithQuery } from '../../../test/test-render'

const TAX_YEAR = 2026

const LOADED_SUMMARY = {
  openItems: 0,
  status: { kind: 'bestimmt' as const, value: 48000 },
}

function renderCockpit(props: Partial<CockpitScreenProps> = {}) {
  return renderWithQuery(<CockpitScreen taxYear={TAX_YEAR} isSignedIn={true} {...props} />)
}

function mockDoneInterview(answers: Record<string, string>) {
  server.use(
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/cockpit`, () => HttpResponse.json(LOADED_SUMMARY, { status: 200 })),
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/steuerschaetzung`, () =>
      HttpResponse.json({ kind: 'offen', missing: ['lohnsteuer'] }, { status: 200 }),
    ),
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/interview`, () =>
      HttpResponse.json({ answers, nextStep: { kind: 'done' }, openItems: 0 }, { status: 200 }),
    ),
  )
}

/** Master data says married, and the coupling names Sabine Weber as person B under the given filing type. */
function marriedCoupleHandlers(filingType: 'zusammen' | 'einzel') {
  return [
    http.get('*/v1/stammdaten', () => HttpResponse.json({ familienstand: 'verheiratet', missing: [] })),
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () =>
      HttpResponse.json({
        filingType,
        personBUserId: null,
        invitationCode: null,
        personBHasOwnAccount: false,
        personB: { firstName: 'Sabine', lastName: 'Weber', steuerId: null, geburtsdatum: null, religion: null, religionConsent: false, beruf: null },
      }),
    ),
  ]
}

describe('Cockpit Screen — Slice 5 Persona Boosters & Dual Cockpit', () => {
  it('shows Erstatten heading and reveals non-persona tiles only when Weitere Themen is expanded', async () => {
    mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
    const onOpenTile = vi.fn()
    renderCockpit({ onOpenTile })

    expect((await screen.findByTestId('cockpit-booster-ueberschrift')).textContent).toBe('Erstattung erhöhen')
    expect(screen.getByTestId('cockpit-kachel-lstb')).toBeTruthy()
    expect(screen.getByTestId('cockpit-kachel-arbeitsweg')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-kachel-kapital')).toBeNull()
    expect(screen.queryByTestId('cockpit-kachel-vermietung')).toBeNull()
    // The § 35a and § 33 boosters are on (ADR-0077): household costs concern everyone and sit up front;
    // medical costs only for pensioners and parents, otherwise under „Weitere Themen“.
    expect(screen.getByTestId('cockpit-kachel-haushalt')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-kachel-gesundheit')).toBeNull()

    const moreToggle = screen.getByTestId('cockpit-weitere-themen')
    expect(moreToggle.textContent).toContain('Weitere Themen')
    fireEvent.click(moreToggle)

    const capitalTile = await screen.findByTestId('cockpit-kachel-kapital')
    expect(screen.getByTestId('cockpit-kachel-vermietung')).toBeTruthy()
    expect(screen.getByTestId('cockpit-kachel-gesundheit')).toBeTruthy()

    fireEvent.click(capitalTile)
    expect(onOpenTile).toHaveBeenCalledWith(expect.objectContaining({ id: 'kapital' }), false)
  })

  it('shows Nachzahlung senken heading and CH main tiles for grenzgaenger when estimate is open or negative, and Erstattung erhöhen when refund is positive', async () => {
    mockDoneInterview({ job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein', familienstand: 'Ledig' })
    const first = renderCockpit()

    expect((await screen.findByTestId('cockpit-booster-ueberschrift')).textContent).toBe('Nachzahlung senken')
    expect(screen.getByTestId('cockpit-kachel-ch')).toBeTruthy()
    expect(screen.queryByTestId('cockpit-kachel-lstb')).toBeNull()
    first.unmount()

    server.use(
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/steuerschaetzung`, () =>
        HttpResponse.json({ kind: 'spanne', result: { from: 12633, to: 12873 }, churchTaxOpen: false }, { status: 200 }),
      ),
    )
    renderCockpit()
    await waitFor(() => {
      expect(screen.getByTestId('cockpit-booster-ueberschrift').textContent).toBe('Erstattung erhöhen')
    })
  })

  it('shows alleinerziehend tile in main section for single parents', async () => {
    mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: '1 Kind', familienstand: 'Geschieden oder getrennt' })
    renderCockpit()

    expect(await screen.findByTestId('cockpit-kachel-kinder')).toBeTruthy()
    expect(screen.getByTestId('cockpit-kachel-alleinerziehend')).toBeTruthy()
  })

  it('renders Du and Partner sections with partner tiles and statuses for verheiratet + zusammen', async () => {
    mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet' })
    server.use(
      ...marriedCoupleHandlers('zusammen'),
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/lstb`, ({ request }) => {
        const person = new URL(request.url).searchParams.get('person')
        if (person === 'B') {
          return HttpResponse.json({
            bruttoarbeitslohn: { kind: 'erfasst', value: 42000 },
            lohnsteuer: { kind: 'erfasst', value: 6000 },
            sozialversicherung: { kind: 'erfasst', value: 8400 },
            state: { kind: 'vollstaendig', bruttoarbeitslohn: 42000, lohnsteuer: 6000, sozialversicherung: 8400 },
          })
        }
        return HttpResponse.json({
          bruttoarbeitslohn: { kind: 'offen' },
          lohnsteuer: { kind: 'offen' },
          sozialversicherung: { kind: 'offen' },
          state: { kind: 'unvollstaendig', open: ['bruttoarbeitslohn'], unclear: [] },
        })
      }),
    )

    const onOpenPartner = vi.fn()
    renderCockpit({ onOpenPartner })

    expect((await screen.findByTestId('cockpit-bereich-du')).textContent).toBe('Du')
    expect((await screen.findByTestId('cockpit-bereich-partner')).textContent).toBe('Sabine')
    expect((await screen.findByTestId('partner-lstb-status')).textContent).toBe('Erledigt')
    expect((await screen.findByTestId('partner-arbeitsweg-status')).getAttribute('aria-label')).toBe('Offen')

    fireEvent.click(screen.getByTestId('partner-lstb'))
    expect(onOpenPartner).toHaveBeenCalledWith('lstb', 'Sabine')

    fireEvent.click(screen.getByTestId('partner-arbeitsweg'))
    expect(onOpenPartner).toHaveBeenCalledWith('arbeitsweg', 'Sabine')
  })

  it('shows only the pension tile for a retired Person B, and the Swiss certificate for a Grenzgänger B (ADR-0088)', async () => {
    const coupling = http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () =>
      HttpResponse.json({ filingType: 'zusammen', personBUserId: null, invitationCode: null, personBHasOwnAccount: false, personB: { firstName: 'Sabine', lastName: 'Weber', steuerId: null, geburtsdatum: null, religion: null, religionConsent: false, beruf: null } }),
    )
    mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Rente' })
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ familienstand: 'verheiratet', missing: [] })), coupling)
    const onOpenPartner = vi.fn()
    const first = renderCockpit({ onOpenPartner })
    fireEvent.click(await screen.findByTestId('partner-rente'))
    expect(onOpenPartner).toHaveBeenCalledWith('rente', 'Sabine')
    expect(screen.queryByTestId('partner-lstb')).toBeNull()
    expect(screen.queryByTestId('partner-schweiz')).toBeNull()
    first.unmount()

    // An end date on a single Swiss route is not a switch to or from a German job.
    server.use(http.get(`*/v1/steuerjahre/${TAX_YEAR}/arbeitsweg`, () => HttpResponse.json({
      inputs: { periodFrom: '01.11.2025', periodTo: '31.12.2025' }, workdays: null, commuterAllowance: null,
    })))
    mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Ja, in die Schweiz' })
    renderCockpit({ onOpenPartner })
    expect(await screen.findByTestId('partner-schweiz')).toBeTruthy()
    // UX review H7: a partner who works only in Switzerland has no German LStB to enter.
    expect(screen.queryByTestId('partner-lstb')).toBeNull()
    expect(screen.getByTestId('partner-arbeitsweg')).toBeTruthy()
    expect(screen.queryByTestId('partner-rente')).toBeNull()
  })

  it('offers the German LStB to a Grenzgänger B who changed job in the year (Strom-vs-chat S1, ADR-0079)', async () => {
    const coupling = http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () =>
      HttpResponse.json({ filingType: 'zusammen', personBUserId: null, invitationCode: null, personBHasOwnAccount: false, personB: { firstName: 'Nora', lastName: 'Sommer', steuerId: null, geburtsdatum: null, religion: null, religionConsent: false, beruf: null } }),
    )
    mockDoneInterview({ job: 'Angestellt', ausland: 'Ja, in die Schweiz', kinder: 'Nein', familienstand: 'Verheiratet', 'partner-job': 'Angestellt', 'partner-ausland': 'Ja, in die Schweiz' })
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ familienstand: 'verheiratet', missing: [] })),
      coupling,
      // B's way to work records the change of job: the first way ends, a second one starts.
      http.get(`*/v1/steuerjahre/${TAX_YEAR}/arbeitsweg`, ({ request }) =>
        new URL(request.url).searchParams.get('person') === 'B'
          ? HttpResponse.json({ inputs: { periodTo: '31.08.2025', secondFrom: '01.09.2025', secondOneWayKm: 70 }, workdays: null, commuterAllowance: null })
          : HttpResponse.json({ inputs: null, workdays: null, commuterAllowance: null }),
      ),
    )
    renderCockpit({ onOpenPartner: vi.fn() })
    expect(await screen.findByTestId('partner-schweiz')).toBeTruthy()
    expect(await screen.findByTestId('partner-lstb')).toBeTruthy()
  })

  it('hides Dual Cockpit partner section when filingType is einzel', async () => {
    mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet' })
    server.use(
      ...marriedCoupleHandlers('einzel'),
    )

    renderCockpit()

    await screen.findByTestId('cockpit-kacheln')
    expect(screen.queryByTestId('cockpit-bereich-du')).toBeNull()
    expect(screen.queryByTestId('cockpit-bereich-partner')).toBeNull()
    expect(screen.queryByTestId('partner-lstb')).toBeNull()
  })

  it('opens Partner route from Dual Cockpit without partner name in URL and returns to CockpitHome on close', async () => {
    server.use(
      http.get('*/api/auth/get-session', () =>
        HttpResponse.json({
          user: { id: 'u1', email: 'thomas@beispiel.de', name: 'Thomas' },
          session: { id: 's1' },
        }),
      ),
      http.get(`*/v1/steuerjahre/*/cockpit`, () => HttpResponse.json(LOADED_SUMMARY, { status: 200 })),
      http.get(`*/v1/steuerjahre/*/steuerschaetzung`, () =>
        HttpResponse.json({ kind: 'offen', missing: ['lohnsteuer'] }, { status: 200 }),
      ),
      http.get(`*/v1/steuerjahre/*/interview`, () =>
        HttpResponse.json(
          { answers: { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Verheiratet' }, nextStep: { kind: 'done' }, openItems: 0 },
          { status: 200 },
        ),
      ),
      http.get('*/v1/stammdaten', () => HttpResponse.json({ familienstand: 'verheiratet', missing: [] })),
      http.get(`*/v1/steuerjahre/*/kopplung`, () =>
        HttpResponse.json({
          filingType: 'zusammen',
          personBUserId: null,
          invitationCode: null,
          personBHasOwnAccount: false,
          personB: { firstName: 'Sabine', lastName: 'Weber', steuerId: null, geburtsdatum: null, religion: null, religionConsent: false, beruf: null },
        }),
      ),
    )

    const urls: string[] = []
    const authClient = createAppAuthClient('http://localhost:3000')
    renderWithQuery(
      <AuthClientProvider client={authClient}>
        <ShellStateProvider onRegister={() => {}} onLogin={() => {}} onSignedOut={() => {}}>
          <NavigationContainer
            linking={linking}
            onStateChange={(state) => {
              urls.push(JSON.stringify(state))
            }}
          >
            <CockpitStack />
          </NavigationContainer>
        </ShellStateProvider>
      </AuthClientProvider>,
    )

    const partnerTile = await screen.findByTestId('partner-lstb')
    fireEvent.click(partnerTile)

    expect(await screen.findByText('Lohnsteuerbescheinigung von Sabine')).toBeTruthy()
    expect(urls.join(' ')).not.toContain('Sabine')

    fireEvent.click(screen.getByTestId('sheet-schliessen'))

    await waitFor(() => {
      expect(screen.queryByText('Lohnsteuerbescheinigung von Sabine')).toBeNull()
      expect(screen.getByTestId('cockpit-bereich-partner')).toBeTruthy()
    })
  })
})

it('offers a year-specific correction when a joint return still says single in the interview', async () => {
  const answers = { job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' }
  const writes: unknown[] = []
  mockDoneInterview(answers)
  server.use(
    ...marriedCoupleHandlers('zusammen'),
    http.post('*/v1/steuerjahre/:year/interview/antworten', async ({ request, params }) => {
      writes.push([params.year, await request.json()])
      if (writes.length === 1) return HttpResponse.json({}, { status: 409 })
      answers.familienstand = 'Verheiratet'
      return HttpResponse.json({ answers, nextStep: { kind: 'done' }, openItems: 0 })
    }),
  )
  const onOpenMasterData = vi.fn()
  renderCockpit({ onOpenMasterData })
  const button = await screen.findByTestId('cockpit-familienstand-uebernehmen')
  expect(writes).toEqual([])
  expect(screen.queryByTestId('cockpit-fortschritt')).toBeNull()
  fireEvent.click(screen.getByTestId('cockpit-familienstand-pruefen'))
  expect(onOpenMasterData).toHaveBeenCalledOnce()
  fireEvent.click(button)
  await screen.findByTestId('cockpit-familienstand-fehler')
  fireEvent.click(screen.getByTestId('cockpit-familienstand-uebernehmen'))
  await waitFor(() => expect(screen.queryByTestId('cockpit-familienstand-uebernehmen')).toBeNull())
  expect(writes).toHaveLength(2)
  for (const write of writes) expect(write).toEqual([String(TAX_YEAR), { questionId: 'familienstand', value: 'Verheiratet' }])
})

it('does not offer to copy a later marriage into the selected year', async () => {
  mockDoneInterview({ job: 'Angestellt', ausland: 'Nein', kinder: 'Nein', familienstand: 'Ledig' })
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json({ familienstand: 'verheiratet', familienstandSeit: '2027-01-01', missing: [] })),
    http.get(`*/v1/steuerjahre/${TAX_YEAR}/kopplung`, () => HttpResponse.json({ filingType: 'zusammen', personBHasOwnAccount: false })),
  )
  renderCockpit({ onOpenMasterData: vi.fn() })
  await screen.findByTestId('cockpit-familienstand-pruefen')
  expect(screen.queryByTestId('cockpit-familienstand-uebernehmen')).toBeNull()
})
