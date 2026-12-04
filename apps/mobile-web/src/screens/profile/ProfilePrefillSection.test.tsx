// ADR-0121: the Belegabruf in the profile. Invisible without a source; with one, the code is requested or entered,
// the retrieval says what it filled, and ending it asks first and says how the authorisation was withdrawn.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { getLstbControllerGetLstbQueryKey } from '@steuereule/api-client'
import { createAppAuthClient } from '../../auth/auth-client'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { ProfilePrefillSection } from './ProfilePrefillSection'

const BASE_URL = 'http://localhost:3000'

const renderSection = () =>
  renderWithQuery(<AuthClientProvider client={createAppAuthClient(BASE_URL)}><ProfilePrefillSection /></AuthClientProvider>)

function session(emailVerified: boolean) {
  server.use(http.get(`${BASE_URL}/api/auth/get-session`, () => HttpResponse.json({ session: { id: 's1' }, user: { id: 'u1', email: 'kim@beispiel.de', emailVerified } })))
}

type Status = 'keiner' | 'beantragt' | 'aktiv'
const state = (status: Status, extra: Partial<Record<'beantragtAm' | 'briefErwartetAm' | 'letzterAbrufAm', string>> = {}) => ({
  verfuegbar: true,
  status,
  beantragtAm: null,
  briefErwartetAm: null,
  letzterAbrufAm: null,
  ...extra,
})

function serveState(body: ReturnType<typeof state>) {
  server.use(http.get(`${BASE_URL}/v1/belegabruf`, () => HttpResponse.json(body)))
}

async function usable(testId: string): Promise<HTMLElement> {
  const element = await screen.findByTestId(testId)
  await waitFor(() => expect(element.getAttribute('aria-disabled')).not.toBe('true'))
  return element
}

describe('ProfilePrefillSection (ADR-0121)', () => {
  it('is not there while the server has no source', async () => {
    session(true)
    renderSection()
    await waitFor(() => expect(screen.queryByTestId('profil-belegabruf')).toBeNull())
  })

  it('requests the code and says when the letter should be there', async () => {
    session(true)
    serveState(state('keiner'))
    let requested = 0
    server.use(
      http.post(`${BASE_URL}/v1/belegabruf/antrag`, () => {
        requested += 1
        serveState(state('beantragt', { beantragtAm: '2026-12-03', briefErwartetAm: '2026-12-17' }))
        return HttpResponse.json(state('beantragt', { beantragtAm: '2026-12-03', briefErwartetAm: '2026-12-17' }))
      }),
    )
    renderSection()
    fireEvent.click(await usable('profil-belegabruf-anfordern'))
    expect((await screen.findByTestId('profil-belegabruf-unterwegs')).textContent).toContain('17.12.2026')
    expect(requested).toBe(1)
  })

  it('takes a code the user already has and says what the first retrieval filled', async () => {
    session(true)
    serveState(state('keiner'))
    const bodies: unknown[] = []
    server.use(
      http.put(`${BASE_URL}/v1/belegabruf/code`, async ({ request }) => {
        bodies.push(await request.json())
        serveState(state('aktiv', { letzterAbrufAm: '2026-12-03T10:00:00.000Z' }))
        return HttpResponse.json({ zustand: state('aktiv'), abruf: { geaenderteMeldungen: 2, gefuellt: 7, vorgeschlagen: 1 } })
      }),
    )
    const { client } = renderSection()
    const lstbKey = getLstbControllerGetLstbQueryKey(2025)
    client.setQueryData(lstbKey, { data: {}, status: 200 })
    fireEvent.click(await usable('profil-belegabruf-code-vorhanden'))
    fireEvent.change(screen.getByTestId('profil-belegabruf-code'), { target: { value: 'AB12C-3DE45' } })
    fireEvent.click(await usable('profil-belegabruf-code-senden'))
    expect((await screen.findByTestId('profil-belegabruf-ergebnis')).textContent).toContain('7 Felder gefüllt, 1 Vorschläge')
    expect(bodies).toEqual([{ code: 'AB12C-3DE45' }])
    expect((await screen.findByTestId('profil-belegabruf-aktiv')).textContent).toContain('03.12.2026')
    // The retrieval filled the masks: the year's reads are stale, so the masks show the new values.
    expect(client.getQueryState(lstbKey)?.isInvalidated).toBe(true)
  })

  it('says so when the tax office refuses the code, or the tax ID is missing', async () => {
    session(true)
    serveState(state('beantragt', { beantragtAm: '2026-12-03', briefErwartetAm: '2026-12-17' }))
    server.use(http.put(`${BASE_URL}/v1/belegabruf/code`, () => HttpResponse.json({ code: 'PREFILL_CODE_REFUSED', message: 'nein' }, { status: 400 })))
    renderSection()
    fireEvent.change(await screen.findByTestId('profil-belegabruf-code'), { target: { value: '00000-00000' } })
    fireEvent.click(await usable('profil-belegabruf-code-senden'))
    expect((await screen.findByTestId('profil-belegabruf-fehler')).textContent).toContain('nicht angenommen')
  })

  it('names the missing tax ID when the request needs it', async () => {
    session(true)
    serveState(state('keiner'))
    server.use(http.post(`${BASE_URL}/v1/belegabruf/antrag`, () => HttpResponse.json({ code: 'TAX_ID_MISSING', message: 'fehlt' }, { status: 422 })))
    renderSection()
    fireEvent.click(await usable('profil-belegabruf-anfordern'))
    expect((await screen.findByTestId('profil-belegabruf-fehler')).textContent).toContain('Steuer-ID')
  })

  it('ends the retrieval only after asking, and points to Mein ELSTER when it could not withdraw', async () => {
    session(true)
    serveState(state('aktiv'))
    let ended = 0
    server.use(
      http.delete(`${BASE_URL}/v1/belegabruf`, () => {
        ended += 1
        serveState(state('keiner'))
        return HttpResponse.json({ widerruf: 'nicht-unterstuetzt' })
      }),
    )
    renderSection()
    fireEvent.click(await usable('profil-belegabruf-beenden'))
    expect(ended).toBe(0)
    fireEvent.click(await screen.findByTestId('rueckfrage-prefillEnd-confirm'))
    expect((await screen.findByTestId('profil-belegabruf-beendet')).textContent).toContain('Mein ELSTER')
    expect(ended).toBe(1)
  })

  it('cannot be set up before the address is confirmed, and says why', async () => {
    session(false)
    serveState(state('keiner'))
    renderSection()
    expect(await screen.findByTestId('profil-belegabruf-unbestaetigt')).toBeTruthy()
    expect((await screen.findByTestId('profil-belegabruf-anfordern')).getAttribute('aria-disabled')).toBe('true')
  })

  it('switches the e-mail on new reports on with the reminder consent the API records', async () => {
    session(true)
    serveState(state('aktiv'))
    const puts: string[] = []
    server.use(
      http.put(`${BASE_URL}/v1/erinnerungen/:kind/:channel`, ({ request }) => {
        puts.push(new URL(request.url).pathname)
        return HttpResponse.json({ settings: [{ kind: 'new-tax-office-reports', channel: 'email', enabled: true }] })
      }),
    )
    renderSection()
    const toggle = await screen.findByRole<HTMLInputElement>('switch', { name: 'E-Mail bei neuen Meldungen' })
    await waitFor(() => expect(toggle.disabled).toBe(false))
    expect(toggle.checked).toBe(false)
    fireEvent.click(toggle)
    await waitFor(async () => expect((await screen.findByRole<HTMLInputElement>('switch', { name: 'E-Mail bei neuen Meldungen' })).checked).toBe(true))
    expect(puts).toEqual(['/v1/erinnerungen/new-tax-office-reports/email'])
  })
})
