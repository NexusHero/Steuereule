import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { LinkResponseDto, MasterDataResponseDto } from '@steuereule/api-client'
import { server } from '../../../test/test-msw-server'
import { MasterDataScreen } from './MasterDataScreen'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { createAppAuthClient } from '../../auth/auth-client'
import { confirmAction } from '../../../test/test-confirm'
import { makeTestQueryClient, renderWithQuery } from '../../../test/test-render'

const LEER: MasterDataResponseDto = {
  revision: 'empty',
  geburtsdatum: null,
  strasse: null,
  hausnummer: null,
  hausnummerZusatz: null,
  plz: null,
  wohnort: null,
  beruf: null,
  religion: null,
  familienstand: null,
  familienstandSeit: null,
  iban: null,
  kontoinhaber: null,
  finanzamt: null,
  telefon: null,
  missing: ['geburtsdatum', 'strasse', 'hausnummer', 'plz', 'wohnort', 'religion', 'familienstand', 'iban', 'finanzamt'],
  requiredCount: 9,
}

function renderScreen(taxYear?: number, onOpenTaxClasses?: () => void) {
  const queryClient = makeTestQueryClient()
  renderWithQuery(
    <AuthClientProvider client={createAppAuthClient('http://localhost:3000')}>
      <MasterDataScreen onBack={() => {}} taxYear={taxYear ?? 2026} {...(onOpenTaxClasses ? { onOpenTaxClasses } : {})} />
    </AuthClientProvider>,
    { client: queryClient },
  )
  return queryClient
}

function input(testId: string, value: string) {
  fireEvent.change(screen.getByTestId(testId), { target: { value } })
}

afterEach(() => server.resetHandlers())

describe('StammdatenScreen (ADR-0050)', () => {
  it.each(['geburtsdatum', 'strasse'] as const)('opens the first missing %s and returns only on a successful explicit save', async field => {
    const back = vi.fn()
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, missing: [field] })),
      http.put('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, missing: [] })),
    )
    renderWithQuery(<MasterDataScreen taxYear={2025} onBack={back} fromCheck />)
    const target = await screen.findByTestId('stammdaten-' + field)
    await waitFor(() => expect(document.activeElement === target).toBe(true))
    input('stammdaten-' + field, field === 'strasse' ? 'Wiesenweg' : '14.03.1980')
    expect(back).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1))
  })

  it.each([
    [['finanzamt', 'iban'], 'iban'],
    [['iban'], 'iban'],
    [['religion', 'familienstand', 'iban'], 'familienstand-ledig'],
    [['religion', 'iban'], 'religion-VD'],
    [['finanzamt'], 'finanzamt'],
  ] as const)('uses the visual order for missing fields %j', async (missing, field) => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, missing })))
    renderWithQuery(<MasterDataScreen taxYear={2025} onBack={vi.fn()} fromCheck />)
    const target = await screen.findByTestId('stammdaten-' + field)
    await waitFor(() => expect(document.activeElement === target).toBe(true))
  })

  it('names how many details the printout still needs', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    expect(await screen.findByText('In diesem Formular fehlen noch 9 Angaben für den Ausdruck.')).toBeTruthy()
  })

  it('limits the missing view to the remaining bank field and restores the other sections', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, missing: ['iban'], beruf: 'Lehrer', familienstand: 'ledig' })))
    renderScreen()
    fireEvent.click(await screen.findByTestId('stammdaten-filter'))
    expect(screen.getByTestId('stammdaten-iban')).toBeTruthy()
    for (const field of ['strasse', 'geburtsdatum', 'plz', 'finanzamt', 'familienstand-ledig', 'religion-VD', 'beruf']) {
      expect(screen.queryByTestId(`stammdaten-${field}`)).toBeNull()
    }
    fireEvent.click(screen.getByTestId('stammdaten-filter'))
    expect(screen.getByDisplayValue('Lehrer')).toBeTruthy()
  })

  it('preserves optional entries when focusing on missing fields', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    fireEvent.change(await screen.findByTestId('stammdaten-beruf'), { target: { value: 'Lehrer' } })
    fireEvent.click(screen.getByTestId('stammdaten-filter'))
    expect(screen.queryByTestId('stammdaten-beruf')).toBeNull()
    expect(screen.getByTestId('stammdaten-strasse')).toBeTruthy()
    fireEvent.click(screen.getByTestId('stammdaten-filter'))
    expect(screen.getByDisplayValue('Lehrer')).toBeTruthy()
  })

  it('marks each missing field and counts them per section, until something is typed', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByText('In diesem Formular fehlen noch 9 Angaben für den Ausdruck.')
    // nine needed fields say „fehlt“; the optional ones (Beruf, Zusatz, Kontoinhaber, Telefon) do not
    expect(screen.getAllByText('fehlt')).toHaveLength(9)
    expect(screen.getByTestId('stammdaten-abschnitt-adresse-fehlen').textContent).toBe('4')
    expect(screen.getByTestId('stammdaten-abschnitt-adresse-fehlen').getAttribute('aria-label')).toBe('4 Angaben fehlen')
    fireEvent.change(screen.getByTestId('stammdaten-strasse'), { target: { value: 'Hauptstr.' } })
    expect(screen.getAllByText('fehlt')).toHaveLength(8)
    expect(screen.getByTestId('stammdaten-abschnitt-adresse-fehlen').textContent).toBe('3')
  })

  it('flags an impossible birth date while typing, and not a valid one', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByText('In diesem Formular fehlen noch 9 Angaben für den Ausdruck.')

    input('stammdaten-geburtsdatum', '31.02.1990')
    expect(await screen.findByTestId('stammdaten-geburtsdatum-ungueltig')).toBeTruthy()

    input('stammdaten-geburtsdatum', '15.03.1990')
    await waitFor(() => expect(screen.queryByTestId('stammdaten-geburtsdatum-ungueltig')).toBeNull())
  })

  // Real-data run: without the consent nothing was saved, and leaving lost all input. Only the religion waits for it.
  it('saves the other fields without the Art. 9 consent tick and keeps only the religion back', async () => {
    const bodies: Record<string, unknown>[] = []
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.put('*/v1/stammdaten', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        bodies.push(body)
        return HttpResponse.json({ ...LEER, plz: body.plz })
      }),
    )
    renderScreen()
    fireEvent.click(await screen.findByText('Evangelisch'))
    input('stammdaten-plz', '01067')
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))

    expect(await screen.findByText('Gespeichert – nur die Religion nicht: Dafür fehlt noch deine Einwilligung.')).toBeTruthy()
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({ plz: '01067', religion: null, religionConsent: false })
    // The pick stays in the form, to be saved once the consent is ticked.
    expect((screen.getByTestId('stammdaten-plz') as HTMLInputElement).value).toBe('01067')
  })

  it('sends German dates as ISO, with consent, and shows the saved state', async () => {
    let body: Record<string, unknown> = {}
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.put('*/v1/stammdaten', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ ...LEER, geburtsdatum: '1990-04-12', religion: 'EV', missing: [] })
      }),
    )
    renderScreen()
    await screen.findByText('In diesem Formular fehlen noch 9 Angaben für den Ausdruck.')
    input('stammdaten-geburtsdatum', '12.4.1990')
    fireEvent.click(screen.getByText('Evangelisch'))
    fireEvent.click(screen.getByTestId('stammdaten-einwilligung'))
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))

    await waitFor(() => expect(body).toMatchObject({ geburtsdatum: '1990-04-12', religion: 'EV', religionConsent: true }))
    expect(await screen.findByText('Gespeichert.')).toBeTruthy()
    expect(await screen.findByText('Alles da für den Ausdruck.')).toBeTruthy()
  })

  it('a rejected save (e.g. wrong IBAN) is named, not swallowed', async () => {
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.put('*/v1/stammdaten', () => HttpResponse.json({ message: ['iban is not a valid IBAN'] }, { status: 400 })),
    )
    renderScreen()
    await screen.findByText('In diesem Formular fehlen noch 9 Angaben für den Ausdruck.')
    input('stammdaten-iban', 'DE00')
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))
    expect(await screen.findByText('Prüf deine Eingaben, etwa Datum, Postleitzahl oder IBAN.')).toBeTruthy()
  })

  describe('Kopplung (Zusammenveranlagung)', () => {
    const MARRIED: MasterDataResponseDto = { ...LEER, familienstand: 'verheiratet' }
    const JOINT: LinkResponseDto = {
      filingType: 'zusammen',
      personBUserId: 'spouse_user-a_2025',
      invitationCode: null,
      personBHasOwnAccount: false,
      personB: { firstName: 'Bea', lastName: 'Muster', steuerId: null, geburtsdatum: null, religion: null, beruf: null },
    }

    it('keeps new partner input when the saved partner is refreshed', async () => {
      let release!: () => void
      const pending = new Promise<void>(resolve => { release = resolve })
      const names: string[] = []
      let current = JOINT
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json(current)),
        http.put('*/v1/steuerjahre/:jahr/kopplung/person-b', async ({ request }) => {
          const { firstName } = await request.json() as { firstName: string }
          names.push(firstName)
          await pending
          current = { ...JOINT, personB: { ...JOINT.personB!, firstName } }
          return HttpResponse.json(current)
        }),
      )
      renderScreen(2025)
      await screen.findByTestId('personb-vorname')
      input('personb-vorname', 'Anna')
      fireEvent.click(screen.getByTestId('personb-speichern'))
      await waitFor(() => expect(names).toEqual(['Anna']))
      input('personb-vorname', 'Annalena')
      release()
      await screen.findByText('Weitere Änderungen sind noch nicht gespeichert.')
      expect((screen.getByTestId('personb-vorname') as HTMLInputElement).value).toBe('Annalena')
      fireEvent.click(screen.getByTestId('personb-speichern'))
      await waitFor(() => expect(names).toEqual(['Anna', 'Annalena']))
    })

    it('lets Person A fill in a partner who has no own account yet', async () => {
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json(JOINT)),
      )
      renderScreen()
      expect(await screen.findByTestId('personb-vorname')).toBeTruthy()
    })

    it('shows the invite code once, from the answer that minted it, and not again on a later read', async () => {
      const minted = { ...JOINT, invitationCode: '9F3A0C71B2E4D658', invitationCodeValidUntil: '2999-01-14T10:00:00.000Z' }
      const stored = { ...JOINT, invitationCode: null, invitationCodeValidUntil: '2999-01-14T10:00:00.000Z' }
      let created = false
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json(created ? stored : { filingType: 'zusammen', personB: JOINT.personB, personBUserId: JOINT.personBUserId, personBHasOwnAccount: false, invitationCode: null, invitationCodeValidUntil: null })),
        http.put('*/v1/steuerjahre/:jahr/kopplung', () => {
          created = true
          return HttpResponse.json(minted)
        }),
      )
      renderScreen()
      fireEvent.click(await screen.findByTestId('kopplung-einladung-erstellen'))
      expect(await screen.findByText('Einladungscode für Partner-Account: 9F3A0C71B2E4D658 (gültig bis 14.01.2999)')).toBeTruthy()
    })

    it('names an open invitation by its validity only and offers a replacement, never a code', async () => {
      const bodies: unknown[] = []
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json({ ...JOINT, invitationCodeValidUntil: '2999-01-14T10:00:00.000Z' })),
        http.put('*/v1/steuerjahre/:jahr/kopplung', async ({ request }) => {
          bodies.push(await request.json())
          return HttpResponse.json({ ...JOINT, invitationCode: 'AAAABBBBCCCCDDDD', invitationCodeValidUntil: '2999-01-14T10:00:00.000Z' })
        }),
      )
      renderScreen()
      expect((await screen.findByTestId('kopplung-einladung-offen')).textContent).toContain('14.01.2999')
      expect(screen.queryByTestId('kopplung-code-anzeige')).toBeNull()
      fireEvent.click(screen.getByTestId('kopplung-einladung-neu'))
      expect(await screen.findByText(/AAAABBBBCCCCDDDD/)).toBeTruthy()
      expect(bodies).toEqual([{ filingType: 'zusammen', newInvitation: true }])
    })

    it('says an expired invitation is expired and offers a new one', async () => {
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () =>
          HttpResponse.json({ ...JOINT, invitationCodeValidUntil: '2000-01-01T00:00:00.000Z' }),
        ),
      )
      renderScreen()
      expect(await screen.findByText(/Einladungscode ist abgelaufen/)).toBeTruthy()
      expect(screen.getByTestId('kopplung-einladung-erstellen')).toBeTruthy()
    })

    it("opens the partner's masks while the partner has no own account", async () => {
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json(JOINT)),
      )
      const opened: string[] = []
      const queryClient = makeTestQueryClient()
      renderWithQuery(<MasterDataScreen onBack={() => {}} taxYear={2025} onRecordPartner={(area, name) => opened.push(`${area}:${name}`)} />, { client: queryClient })
      fireEvent.click(await screen.findByText('Lohnsteuerbescheinigung von Bea erfassen'))
      fireEvent.click(screen.getByText('Schweizer Lohnausweis von Bea erfassen'))
      fireEvent.click(screen.getByText('Arbeitsweg von Bea erfassen'))
      fireEvent.click(screen.getByText('Rente von Bea erfassen'))
      expect(opened).toEqual(['lstb:Bea', 'schweiz:Bea', 'arbeitsweg:Bea', 'rente:Bea'])
      expect(screen.getByLabelText('Vorname Partner (Person B)')).toBeTruthy()
      expect(screen.getByLabelText('Beruf Partner')).toBeTruthy()
    })

    it('sets the Veranlagungsart for the tax year the cockpit shows, not the current one', async () => {
      const set: string[] = []
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json({ filingType: 'keine' })),
        http.put('*/v1/steuerjahre/:jahr/kopplung', ({ params }) => {
          set.push(String(params.jahr))
          return HttpResponse.json(JOINT)
        }),
      )
      renderScreen(2025)
      expect(await screen.findByText(/Veranlagungsart 2025/)).toBeTruthy()
      fireEvent.click(screen.getByTestId('kopplung-zusammen'))
      await waitFor(() => expect(set).toEqual(['2025']))
    })

    it('a new invitation code on an older session asks for the step-up first, not an error', async () => {
      let attempts = 0
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json({ ...JOINT, invitationCode: null, invitationCodeValidUntil: null })),
        http.put('*/v1/steuerjahre/:jahr/kopplung', () => {
          attempts++
          return HttpResponse.json({ code: 'FRESH_AUTH_REQUIRED', message: 'x' }, { status: 400 })
        }),
        http.get('*/api/auth/list-accounts', () => HttpResponse.json([{ providerId: 'credential' }])),
        http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([])),
      )
      renderScreen(2025)
      fireEvent.click(await screen.findByTestId('kopplung-einladung-erstellen'))
      expect(await screen.findByTestId('kopplung-einladung-stepup')).toBeTruthy()
      expect(attempts).toBe(1)
      expect(screen.queryByTestId('kopplung-art-fehler')).toBeNull()
    })

    it('lets the invited partner redeem the code, and says plainly when it is unknown', async () => {
      const codes: string[] = []
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json({ filingType: 'keine' })),
        http.post('*/v1/steuerjahre/:jahr/kopplung/beitreten', async ({ params, request }) => {
          // The code is in the body, never in the path.
          codes.push(`${String(params.jahr)}:${String(((await request.json()) as { code: string }).code)}`)
          return HttpResponse.json({ code: 'INVITATION_CODE_INVALID', message: 'The invitation code is invalid.' }, { status: 404 })
        }),
      )
      renderScreen(2025)
      fireEvent.change(await screen.findByTestId('kopplung-code'), { target: { value: ' c39b4e995366e74a ' } })
      fireEvent.click(screen.getByTestId('kopplung-beitreten'))

      await waitFor(() => expect(codes).toEqual(['2025:C39B4E995366E74A']))
      expect(await screen.findByText('Diesen Code kennen wir nicht. Prüf die Schreibweise.')).toBeTruthy()
    })

    it("records the partner's religion with consent, so the church tax is not left open (real case 2024/2025)", async () => {
      const bodies: unknown[] = []
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () => HttpResponse.json(JOINT)),
        http.put('*/v1/steuerjahre/:jahr/kopplung/person-b', async ({ request }) => {
          bodies.push(await request.json())
          return HttpResponse.json(JOINT)
        }),
      )
      renderScreen(2025)
      fireEvent.click(await screen.findByTestId('personb-religion-RK'))
      // Art. 9 DSGVO: the confession is only sent with the explicit consent.
      fireEvent.click(screen.getByTestId('personb-speichern'))
      expect(await screen.findByTestId('personb-einwilligung-fehlt')).toBeTruthy()
      expect(bodies).toEqual([])
      fireEvent.click(screen.getByTestId('personb-einwilligung'))
      fireEvent.click(screen.getByTestId('personb-speichern'))
      await waitFor(() => expect(bodies).toHaveLength(1))
      expect(bodies[0]).toMatchObject({ religion: 'RK', religionConsent: true })
    })

    it("shows a joined partner's data read-only — it is theirs to change", async () => {
      server.use(
        http.get('*/v1/stammdaten', () => HttpResponse.json(MARRIED)),
        http.get('*/v1/steuerjahre/:jahr/kopplung', () =>
          HttpResponse.json({ ...JOINT, personBUserId: 'user-b', invitationCode: null, personBHasOwnAccount: true }),
        ),
      )
      renderScreen()
      expect(await screen.findByText(/Bea Muster pflegt die Angaben im eigenen Konto/)).toBeTruthy()
      expect(screen.queryByTestId('personb-vorname')).toBeNull()
      expect(screen.queryByTestId('personb-speichern')).toBeNull()
    })
  })

  it('gives every text field a name screen readers can announce', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()

    expect(await screen.findByLabelText('Geburtsdatum (TT.MM.JJJJ)')).toBeTruthy()
    expect(screen.getByLabelText('IBAN für die Erstattung')).toBeTruthy()
    expect(screen.getByLabelText('Zuständiges Finanzamt')).toBeTruthy()
  })

  it('uses numeric keyboard mode for numeric master-data inputs', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()

    const hausnummer = await screen.findByTestId('stammdaten-hausnummer')
    const plz = screen.getByTestId('stammdaten-plz')
    expect(hausnummer.getAttribute('inputmode')).toBe('numeric')
    expect(plz.getAttribute('inputmode')).toBe('numeric')
  })
})

describe('StammdatenScreen PLZ → Ort (#451 slice 3)', () => {
  it('fills the Ort from a one-place postal code, marks it and shows Bundesland and church tax rate', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-plz')
    fireEvent.click(screen.getByText('Römisch-katholisch'))
    input('stammdaten-plz', '80331')
    expect((screen.getByTestId('stammdaten-wohnort') as HTMLInputElement).value).toBe('München')
    expect(screen.getByTestId('stammdaten-ort-aus-plz').textContent).toBe('aus deiner PLZ')
    expect(screen.getByTestId('stammdaten-bundesland').textContent).toContain('Bayern')
    expect(screen.getByTestId('stammdaten-kirchensteuersatz').textContent).toBe('Kirchensteuersatz in Bayern: 8 %')
  })

  it('keeps the prefilled Ort changeable and drops the mark once the user edits it', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-plz')
    input('stammdaten-plz', '10115')
    input('stammdaten-wohnort', 'Berlin-Mitte')
    expect(screen.queryByTestId('stammdaten-ort-aus-plz')).toBeNull()
    input('stammdaten-plz', '80331')
    expect((screen.getByTestId('stammdaten-wohnort') as HTMLInputElement).value).toBe('Berlin-Mitte')
  })

  it('offers a choice when the postal code has several places', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-plz')
    input('stammdaten-plz', '21039')
    expect(screen.getByTestId('stammdaten-plz-auswahl')).toBeTruthy()
    expect(screen.queryByTestId('stammdaten-bundesland')).toBeNull()
    fireEvent.click(screen.getByText('Escheburg'))
    expect((screen.getByTestId('stammdaten-wohnort') as HTMLInputElement).value).toBe('Escheburg')
    expect(screen.queryByTestId('stammdaten-plz-auswahl')).toBeNull()
    expect(screen.getByTestId('stammdaten-bundesland').textContent).toContain('Schleswig-Holstein')
  })

  it('says so when the postal code is not in the table', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-plz')
    input('stammdaten-plz', '00000')
    expect(screen.getByTestId('stammdaten-plz-unbekannt')).toBeTruthy()
  })
})

describe('StammdatenScreen address search (ADR-0065)', () => {
  const value = (testId: string) => (screen.getByTestId(testId) as HTMLInputElement).value

  it('fills street, house number, postal code and place from one picked suggestion', async () => {
    let asked: unknown = null
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.post('*/v1/adressen/suche', async ({ request }) => {
        asked = await request.json()
        return HttpResponse.json({
          available: true,
          houseNumber: '12a',
          hits: [
            { street: 'Hauptstraße', postalCode: '50667', city: 'Köln', state: 'NW' },
            { street: 'Hauptstraße', postalCode: '51143', city: 'Köln', state: 'NW' },
          ],
        })
      }),
    )
    renderScreen()
    await screen.findByTestId('stammdaten-adresssuche')
    input('stammdaten-adresssuche', 'Hauptstr. 12a, Köln')

    const first = await screen.findByTestId('stammdaten-adresssuche-treffer-0')
    expect(first.textContent).toBe('Hauptstraße 12a, 50667 Köln')
    expect(asked).toEqual({ query: 'Hauptstr. 12a, Köln' })
    fireEvent.click(first)

    expect(value('stammdaten-strasse')).toBe('Hauptstraße')
    expect(value('stammdaten-hausnummer')).toBe('12')
    expect(value('stammdaten-hausnummerZusatz')).toBe('a')
    expect(value('stammdaten-plz')).toBe('50667')
    expect(value('stammdaten-wohnort')).toBe('Köln')
    expect(value('stammdaten-adresssuche')).toBe('')
    expect(screen.queryByTestId('stammdaten-adresssuche-treffer-0')).toBeNull()
  })

  it('sends the postal code the form already holds and keeps a typed house number when the search found none', async () => {
    let asked: unknown = null
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, plz: '50667', hausnummer: '7' })),
      http.post('*/v1/adressen/suche', async ({ request }) => {
        asked = await request.json()
        return HttpResponse.json({ available: true, houseNumber: null, hits: [{ street: 'Domkloster', postalCode: '50667', city: 'Köln', state: 'NW' }] })
      }),
    )
    renderScreen()
    await screen.findByTestId('stammdaten-adresssuche')
    input('stammdaten-adresssuche', 'Domkl')
    fireEvent.click(await screen.findByTestId('stammdaten-adresssuche-treffer-0'))
    expect(asked).toEqual({ query: 'Domkl', postalCode: '50667' })
    expect(value('stammdaten-strasse')).toBe('Domkloster')
    expect(value('stammdaten-hausnummer')).toBe('7')
  })

  it('does not ask the server for fewer than three characters', async () => {
    let calls = 0
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.post('*/v1/adressen/suche', () => {
        calls += 1
        return HttpResponse.json({ available: true, houseNumber: null, hits: [] })
      }),
    )
    renderScreen()
    await screen.findByTestId('stammdaten-adresssuche')
    input('stammdaten-adresssuche', 'Ha')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(calls).toBe(0)
  })

  it('says so when nothing was found, and when the search is not available', async () => {
    let available = true
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.post('*/v1/adressen/suche', () => HttpResponse.json({ available, houseNumber: null, hits: [] })),
    )
    renderScreen()
    await screen.findByTestId('stammdaten-adresssuche')
    input('stammdaten-adresssuche', 'Gibtesnicht')
    expect(await screen.findByText('Keine passende Straße gefunden. Trag die Adresse bitte unten ein.')).toBeTruthy()

    available = false
    input('stammdaten-adresssuche', 'Gibtesnichtx')
    expect(await screen.findByText('Die Adresssuche ist gerade nicht verfügbar. Trag die Adresse bitte unten ein.')).toBeTruthy()
  })

  it('stays usable when the request fails', async () => {
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.post('*/v1/adressen/suche', () => HttpResponse.error()),
    )
    renderScreen()
    await screen.findByTestId('stammdaten-adresssuche')
    input('stammdaten-adresssuche', 'Hauptstr')
    expect(await screen.findByText('Die Adresssuche ist gerade nicht verfügbar. Trag die Adresse bitte unten ein.')).toBeTruthy()
  })
})

describe('StammdatenScreen date fields', () => {
  it('sets the dots of the birth date while typing and saves it as ISO', async () => {
    let sent: unknown = null
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.put('*/v1/stammdaten', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ ...LEER, geburtsdatum: '1990-04-12' })
      }),
    )
    renderScreen()
    const field = (await screen.findByTestId('stammdaten-geburtsdatum')) as HTMLInputElement
    input('stammdaten-geburtsdatum', '12041990')
    expect(field.value).toBe('12.04.1990')
    expect(field.getAttribute('autocomplete')).toBe('bday')
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))
    await screen.findByText('Gespeichert.')
    expect((sent as { geburtsdatum: string }).geburtsdatum).toBe('1990-04-12')
  })

  it('takes a birth date picked in the calendar, which offers no day after today', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-geburtsdatum')
    const calendar = screen.getByTestId('stammdaten-geburtsdatum-kalender')
    expect(calendar.getAttribute('max')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    fireEvent.change(calendar, { target: { value: '1990-04-12' } })
    expect((screen.getByTestId('stammdaten-geburtsdatum') as HTMLInputElement).value).toBe('12.04.1990')
  })
})

describe('StammdatenScreen house number', () => {
  const value = (testId: string) => (screen.getByTestId(testId) as HTMLInputElement).value

  it('moves the letter of "12a" into the Zusatz field', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-hausnummer')
    input('stammdaten-hausnummer', '12a')
    expect(value('stammdaten-hausnummer')).toBe('12')
    expect(value('stammdaten-hausnummerZusatz')).toBe('a')
  })

  it('leaves a Zusatz that is already there alone', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, hausnummerZusatz: 'Hinterhaus' })))
    renderScreen()
    await screen.findByTestId('stammdaten-hausnummer')
    input('stammdaten-hausnummer', '12a')
    expect(value('stammdaten-hausnummer')).toBe('12a')
    expect(value('stammdaten-hausnummerZusatz')).toBe('Hinterhaus')
  })
})

describe('StammdatenScreen Finanzamt suggestion', () => {
  const office = () => (screen.getByTestId('stammdaten-finanzamt') as HTMLInputElement).value

  it('suggests the Finanzamt of the postal code and takes it on a click', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-plz')
    expect(screen.queryByTestId('stammdaten-finanzamt-vorschlaege')).toBeNull()
    input('stammdaten-plz', '79539')
    expect(screen.getByTestId('stammdaten-finanzamt-vorschlaege').textContent).toContain('Vorschlag nach PLZ')
    fireEvent.click(screen.getByTestId('stammdaten-finanzamt-vorschlag-0'))
    expect(office()).toBe('Finanzamt Lörrach')
    expect(screen.queryByTestId('stammdaten-finanzamt-vorschlaege')).toBeNull()
  })

  it('offers every Finanzamt of a split postal code and says that the user has to choose', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, plz: '50667' })))
    renderScreen()
    const box = await screen.findByTestId('stammdaten-finanzamt-vorschlaege')
    expect(box.textContent).toContain('Mehrere Finanzämter für diese PLZ')
    expect(screen.getByTestId('stammdaten-finanzamt-vorschlag-0').textContent).toBe('Finanzamt Köln-Altstadt')
    expect(screen.getByTestId('stammdaten-finanzamt-vorschlag-1').textContent).toBe('Finanzamt Köln-Mitte')
  })

  it('never replaces a Finanzamt the user typed, it only keeps offering', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, plz: '79539', finanzamt: 'Finanzamt Freiburg-Stadt' })))
    renderScreen()
    await screen.findByTestId('stammdaten-finanzamt-vorschlaege')
    expect(office()).toBe('Finanzamt Freiburg-Stadt')
  })
})

describe('StammdatenScreen IBAN mask', () => {
  it('shows a stored IBAN in blocks of four', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, iban: 'DE89370400440532013000' })))
    renderScreen()
    const field = (await screen.findByTestId('stammdaten-iban')) as HTMLInputElement
    expect(field.value).toBe('DE89 3704 0044 0532 0130 00')
  })

  it('groups and upper-cases while typing, and says when the check digits fit', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-iban')
    input('stammdaten-iban', 'de8937040044')
    expect((screen.getByTestId('stammdaten-iban') as HTMLInputElement).value).toBe('DE89 3704 0044')
    expect(screen.getByTestId('stammdaten-iban-pruefung').textContent).toBe('Die IBAN ist noch nicht vollständig.')
    input('stammdaten-iban', 'de89370400440532013000')
    expect(screen.getByTestId('stammdaten-iban-pruefung').textContent).toBe('Die IBAN ist gültig.')
  })

  it('names a wrong IBAN before saving', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-iban')
    input('stammdaten-iban', 'DE89370400440532013001')
    expect(screen.getByTestId('stammdaten-iban-pruefung').textContent).toBe('Diese IBAN stimmt nicht. Bitte prüf die Ziffern.')
  })

  it('saves the IBAN without the display spaces', async () => {
    let sent: unknown = null
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
      http.put('*/v1/stammdaten', async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ ...LEER, iban: 'DE89370400440532013000' })
      }),
    )
    renderScreen()
    await screen.findByTestId('stammdaten-iban')
    input('stammdaten-iban', 'de89 3704 0044 0532 0130 00')
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))
    await screen.findByText('Gespeichert.')
    expect((sent as { iban: string }).iban).toBe('DE89370400440532013000')
  })
})

describe('StammdatenScreen small helpers (#452 slice 5)', () => {
  it('names the bank of a German IBAN offline (AC 8)', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    renderScreen()
    await screen.findByTestId('stammdaten-iban')
    input('stammdaten-iban', 'DE89 3704 0044 0532 0130 00')
    expect(screen.getByTestId('stammdaten-iban-bank').textContent).toMatch(/Commerzbank.*aus der IBAN/)
  })

  it('checks the partner’s Steuer-ID while typing, without blocking (AC 9)', async () => {
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, familienstand: 'verheiratet' })),
      http.get('*/v1/steuerjahre/:jahr/kopplung', () =>
        HttpResponse.json({ filingType: 'zusammen', personBUserId: 'spouse_x', invitationCode: null, invitationCodeValidUntil: null, personBHasOwnAccount: false, personB: null }),
      ),
    )
    renderScreen(2025)
    const field = await screen.findByTestId('personb-steuerid')
    fireEvent.change(field, { target: { value: '86095742718' } })
    expect(screen.getByTestId('personb-steuerid-hinweis')).toBeTruthy()
    fireEvent.change(field, { target: { value: '86095742719' } })
    expect(screen.queryByTestId('personb-steuerid-hinweis')).toBeNull()
  })

  it('offers the tax class calculator to a married user, and only to one (#651)', async () => {
    let opened = 0
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, familienstand: 'verheiratet' })))
    renderScreen(2026, () => (opened += 1))
    fireEvent.click(await screen.findByTestId('steuerklassen-rechner-oeffnen'))
    expect(opened).toBe(1)
  })

  it('no tax class calculator for a single user (#651)', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, familienstand: 'ledig' })))
    renderScreen(2026, () => {})
    await screen.findByTestId('stammdaten-iban')
    expect(screen.queryByTestId('steuerklassen-rechner-oeffnen')).toBeNull()
  })

  it('shows a lasting spouse link and offers to end it from this year (AC 2)', async () => {
    let ended = 0
    server.use(
      http.get('*/v1/stammdaten', () => HttpResponse.json({ ...LEER, familienstand: 'verheiratet' })),
      http.get('*/v1/steuerjahre/:jahr/kopplung', () =>
        HttpResponse.json({ filingType: 'zusammen', personBUserId: 'user-b', invitationCode: null, invitationCodeValidUntil: null, personBHasOwnAccount: true, personB: null }),
      ),
      http.get('*/v1/steuerjahre/:jahr/haushalt', () =>
        HttpResponse.json({ householdUserId: 'u', persons: [], candidates: [], partnerLink: { validFromYear: 2025, endedFromYear: null, ownAccount: true } }),
      ),
      http.post('*/v1/steuerjahre/2026/haushalt/partner/nicht-mehr-dabei', () => {
        ended += 1
        return HttpResponse.json({ householdUserId: 'u', persons: [], candidates: [], partnerLink: { validFromYear: 2025, endedFromYear: 2026, ownAccount: true } })
      }),
    )
    renderScreen(2026)
    expect((await screen.findByTestId('kopplung-verknuepft')).textContent).toContain('seit 2025')
    fireEvent.click(screen.getByTestId('kopplung-beenden'))
    confirmAction('endPartnerLink')
    await waitFor(() => expect(ended).toBe(1))
  })

  it('shows the employers recorded on the certificates, and none in a fresh account (Echtdatentest 18.11.2026)', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    server.use(http.get('*/v1/arbeitgeber', () => HttpResponse.json([{ name: 'Rheinmetall Air Defence AG', strasse: 'Birchstrasse 155', plzOrt: '8050 Zürich' }])))
    renderScreen()

    const card = await screen.findByTestId('stammdaten-unternehmen-card')
    expect(card.textContent).toContain('Rheinmetall Air Defence AG')
    expect(card.textContent).not.toContain('Novartis')
    expect(screen.queryByTestId('stammdaten-unternehmen-hinzufuegen')).toBeNull()
  })

  it('leaves the employer card out while nothing is recorded', async () => {
    server.use(http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)))
    server.use(http.get('*/v1/arbeitgeber', () => HttpResponse.json([])))
    renderScreen()
    await screen.findByTestId('stammdaten-speichern')
    expect(screen.queryByTestId('stammdaten-unternehmen-card')).toBeNull()
  })
})

it.each([false, true])('preserves edits during a save with autosave switched on mid-request = %s', async (enableAutosave) => {
  let notifyStarted!: () => void
  const started = new Promise<void>((resolve) => { notifyStarted = resolve })
  let finish!: () => void
  const pending = new Promise<void>((resolve) => { finish = resolve })
  const streets: string[] = []
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
    http.put('*/v1/stammdaten', async ({ request }) => {
      const { strasse } = await request.json() as { strasse: string }
      streets.push(strasse)
      notifyStarted()
      await pending
      return HttpResponse.json({ ...LEER, strasse })
    }),
  )
  renderScreen()
  const field = await screen.findByTestId('stammdaten-strasse') as HTMLInputElement
  input('stammdaten-strasse', 'Alt')
  fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  await started
  expect(field.disabled || field.readOnly).toBe(false)
  if (enableAutosave) fireEvent.click(screen.getByTestId('stammdaten-autosave'))
  input('stammdaten-strasse', 'Neu')
  expect(field.value).toBe('Neu')
  finish()
  if (!enableAutosave) {
    await screen.findByText('Weitere Änderungen sind noch nicht gespeichert.')
    expect(screen.queryByText('Gespeichert.')).toBeNull()
    expect((screen.getByTestId('stammdaten-strasse') as HTMLInputElement).value).toBe('Neu')
    fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  }
  await screen.findByText('Gespeichert.', {}, { timeout: 3500 })
  expect(streets).toEqual(['Alt', 'Neu'])
})

it('autosaves only after opting in and coalesces rapid edits', async () => {
  const sent: string[] = []
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
    http.put('*/v1/stammdaten', async ({ request }) => {
      const { strasse } = await request.json() as { strasse: string }
      sent.push(strasse)
      return HttpResponse.json({ ...LEER, strasse })
    }),
  )
  renderScreen()
  const toggle = await screen.findByTestId('stammdaten-autosave')
  expect(toggle.getAttribute('role')).toBe('switch')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  input('stammdaten-strasse', 'H')
  expect(sent).toEqual([])
  fireEvent.click(toggle)
  input('stammdaten-strasse', 'Haupt')
  input('stammdaten-strasse', 'Hauptweg')
  await screen.findByText('Gespeichert.', {}, { timeout: 3500 })
  const status = screen.getByTestId('stammdaten-autosave-status')
  expect(status.textContent).toBe('Gespeichert.')
  expect(status.compareDocumentPosition(screen.getByTestId('stammdaten-strasse')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(sent).toEqual(['Hauptweg'])
})

it('retains the draft after an offline autosave and allows a manual retry', async () => {
  const writes: string[] = []
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
    http.put('*/v1/stammdaten', async ({ request }) => {
      const { strasse } = await request.json() as { strasse: string }
      writes.push(strasse)
      return writes.length === 1 ? HttpResponse.error() : HttpResponse.json({ ...LEER, strasse })
    }),
  )
  renderScreen()
  fireEvent.click(await screen.findByTestId('stammdaten-autosave'))
  input('stammdaten-strasse', 'Parkweg')
  await screen.findByText('Speichern hat nicht geklappt. Prüf die Verbindung.', {}, { timeout: 3500 })
  expect(screen.queryByText('Gespeichert.')).toBeNull()
  expect(screen.getByTestId('stammdaten-autosave-status').textContent).toMatch(/Verbindung/)
  fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  await screen.findByText('Gespeichert.')
  expect(screen.queryByTestId('stammdaten-autosave-status')).toBeNull()
  expect(writes).toEqual(['Parkweg', 'Parkweg'])
})

it('pauses autosave for an incomplete IBAN, names the field, then resumes after correction', async () => {
  let writes = 0
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
    http.put('*/v1/stammdaten', () => {
      writes++
      return HttpResponse.json(LEER)
    }),
  )
  renderScreen()
  fireEvent.click(await screen.findByTestId('stammdaten-autosave'))
  input('stammdaten-iban', 'DE89')
  const paused = screen.getByText('Automatisches Speichern pausiert. Prüfe das Feld „IBAN“.')
  expect(paused).toBeTruthy()
  await new Promise(resolve => setTimeout(resolve, 1400))
  expect(writes).toBe(0)
  input('stammdaten-iban', 'DE89370400440532013000')
  await screen.findByText('Gespeichert.', {}, { timeout: 3500 })
  expect(writes).toBe(1)
})

it('keeps the draft and pauses autosave on a conflicting write from another editor', async () => {
  const versions: string[] = []
  let current = { ...LEER, revision: 'one' }
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(current)),
    http.put('*/v1/stammdaten', async ({ request }) => {
      versions.push((await request.json() as {revision: string}).revision)
      return HttpResponse.json({ code: 'MASTER_DATA_CHANGED' }, { status: 409 })
    }),
  )
  renderScreen()
  fireEvent.click(await screen.findByTestId('stammdaten-autosave'))
  input('stammdaten-strasse', 'Entwurf')
  current = { ...LEER, strasse: 'Gespeichert', revision: 'two' }
  const reload = await screen.findByTestId('stammdaten-reload', {}, {timeout: 3500})
  expect(versions).toEqual(['one'])
  expect((screen.getByTestId('stammdaten-strasse') as HTMLInputElement).value).toBe('Entwurf')
  expect(screen.queryByTestId('stammdaten-autosave')).toBeNull()
  fireEvent.click(reload)
  await waitFor(() => expect((screen.getByTestId('stammdaten-strasse') as HTMLInputElement).value).toBe('Gespeichert'))
  expect(screen.getByTestId('stammdaten-autosave').getAttribute('aria-checked')).toBe('false')
})

it('combines unrelated edits and lets the user resolve a conflicting field before saving the new revision', async () => {
  const submitted: unknown[] = []
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(submitted.length
      ? { ...LEER, revision: 'two', beruf: 'Lehrer', telefon: '040123' }
      : { ...LEER, revision: 'one' })),
    http.put('*/v1/stammdaten', async ({ request }) => {
      submitted.push(await request.json())
      return submitted.length === 1
        ? HttpResponse.json({ code: 'MASTER_DATA_CHANGED' }, { status: 409 })
        : HttpResponse.json({ ...LEER, revision: 'three' })
    }),
  )
  renderScreen()
  await screen.findByTestId('stammdaten-beruf')
  input('stammdaten-beruf', 'Arzt')
  input('stammdaten-strasse', 'Ring')
  fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  const compare = await screen.findByText('Änderungen vergleichen')
  expect(document.activeElement?.textContent).toContain('Die Stammdaten wurden inzwischen')
  expect(document.activeElement).not.toBe(document.body)
  fireEvent.click(compare)
  const choose = await screen.findByText('Gespeicherten Wert übernehmen')
  expect(screen.getByText(/Lehrer/)).toBeTruthy()
  expect(screen.getByText(/Arzt/)).toBeTruthy()
  expect(submitted).toHaveLength(1)
  fireEvent.click(choose)
  await screen.findByText('Änderungen zusammengeführt. Prüfe deine Angaben und speichere sie.')
  fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  await waitFor(() => expect(submitted[1]).toMatchObject({ revision: 'two', beruf: 'Lehrer', telefon: '040123', strasse: 'Ring' }))
})

it('preserves typing during a save of an unchanged form and during the subsequent comparison', async () => {
  let release!: () => void
  const pause = new Promise<void>(resolve => { release = resolve })
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(LEER)),
    http.put('*/v1/stammdaten', async () => {
      await pause
      return HttpResponse.json({ code: 'MASTER_DATA_CHANGED' }, { status: 409 })
    }),
  )
  renderScreen()
  fireEvent.click(await screen.findByTestId('stammdaten-speichern'))
  input('stammdaten-beruf', 'Ärztin')
  release()
  const compare = await screen.findByText('Änderungen vergleichen')
  expect((screen.getByTestId('stammdaten-beruf') as HTMLInputElement).value).toBe('Ärztin')
  let finish!: () => void
  const hold = new Promise<void>(resolve => { finish = resolve })
  server.use(http.get('*/v1/stammdaten', async () => {
    await hold
    return HttpResponse.json({ ...LEER, revision: 'new', telefon: '040123' })
  }))
  fireEvent.click(compare)
  input('stammdaten-beruf', 'Fachärztin')
  finish()
  await screen.findByText(/Du hast beim Laden weitergeschrieben/)
  expect((screen.getByTestId('stammdaten-beruf') as HTMLInputElement).value).toBe('Fachärztin')
})

it('offers a retry instead of promising autosave when a background refresh fails', async () => {
  let offline = false
  server.use(http.get('*/v1/stammdaten', () => offline ? HttpResponse.error() : HttpResponse.json(LEER)))
  const client = renderScreen()
  fireEvent.click(await screen.findByTestId('stammdaten-autosave'))
  input('stammdaten-beruf', 'Entwurf')
  offline = true
  await client.refetchQueries({ queryKey: ['/v1/stammdaten'] })
  const retry = await screen.findByText('Aktuellen Stand erneut laden')
  expect(screen.queryByText('Änderungen werden gleich gespeichert.')).toBeNull()
  offline = false
  fireEvent.click(retry)
  await waitFor(() => expect(screen.queryByText('Aktuellen Stand erneut laden')).toBeNull())
  expect((screen.getByTestId('stammdaten-beruf') as HTMLInputElement).value).toBe('Entwurf')
})

it('keeps consent and account details with their own group through a second conflict', async () => {
  const submitted: unknown[] = []
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(submitted.length ? {
      ...LEER, revision: String(submitted.length), religion: 'RK', kontoinhaber: 'Anna',
      telefon: submitted.length === 2 ? '040123' : null,
    } : LEER)),
    http.put('*/v1/stammdaten', async ({ request }) => {
      submitted.push(await request.json())
      return submitted.length < 3
        ? HttpResponse.json({ code: 'MASTER_DATA_CHANGED' }, { status: 409 })
        : HttpResponse.json({ ...LEER, revision: 'three' })
    }),
  )
  renderScreen()
  fireEvent.click(await screen.findByText('Evangelisch'))
  input('stammdaten-iban', 'DE89370400440532013000')
  const save = () => fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  save()
  fireEvent.click(await screen.findByText('Änderungen vergleichen'))
  fireEvent.click(await screen.findByText('Gespeicherten Wert übernehmen'))
  fireEvent.click(await screen.findByText('Meinen Entwurf behalten'))
  fireEvent.click(await screen.findByText('Auswahl rückgängig machen'))
  expect(screen.getByText('Gespeicherten Wert übernehmen')).toBeTruthy()
  fireEvent.click(screen.getByText('Meinen Entwurf behalten'))
  save()
  fireEvent.click(await screen.findByText('Änderungen vergleichen'))
  await screen.findByText(/Änderungen zusammengeführt/)
  save()
  await waitFor(() => expect(submitted[2]).toMatchObject({
    revision: '2', religion: 'RK', religionConsent: true, iban: 'DE89370400440532013000', kontoinhaber: null, telefon: '040123',
  }))
})

it('uses the saved value when a local change is only whitespace and keeps independent changes', async () => {
  const submitted: unknown[] = []
  server.use(
    http.get('*/v1/stammdaten', () => HttpResponse.json(submitted.length
      ? { ...LEER, revision: 'new', beruf: 'Autorin' }
      : { ...LEER, beruf: 'Lehrerin' })),
    http.put('*/v1/stammdaten', async ({ request }) => {
      submitted.push(await request.json())
      return submitted.length === 1
        ? HttpResponse.json({ code: 'MASTER_DATA_CHANGED' }, { status: 409 })
        : HttpResponse.json({ ...LEER, revision: 'saved' })
    }),
  )
  renderScreen()
  await screen.findByTestId('stammdaten-beruf')
  input('stammdaten-beruf', 'Lehrerin ')
  input('stammdaten-telefon', '040123')
  fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  fireEvent.click(await screen.findByText('Änderungen vergleichen'))
  await screen.findByText(/Änderungen zusammengeführt/)
  fireEvent.click(screen.getByTestId('stammdaten-speichern'))
  await waitFor(() => expect(submitted[1]).toMatchObject({ beruf: 'Autorin', telefon: '040123', revision: 'new' }))
})
