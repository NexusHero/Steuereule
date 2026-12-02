// ADR-0118 §4: the reminders are switched per kind in the profile, off until switched on, and only for a confirmed address.
import { describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { createAppAuthClient } from '../../auth/auth-client'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { ProfileRemindersSection } from './ProfileRemindersSection'

const BASE_URL = 'http://localhost:3000'

const renderSection = () => renderWithQuery(<AuthClientProvider client={createAppAuthClient(BASE_URL)}><ProfileRemindersSection /></AuthClientProvider>)

function session(emailVerified: boolean) {
  server.use(http.get(`${BASE_URL}/api/auth/get-session`, () => HttpResponse.json({ session: { id: 's1' }, user: { id: 'u1', email: 'kim@beispiel.de', emailVerified } })))
}

const settings = (objection: boolean, filing: boolean) => ({
  settings: [
    { kind: 'objection-deadline', channel: 'email', enabled: objection },
    { kind: 'filing-deadline', channel: 'email', enabled: filing },
  ],
})

const switchOf = (name: 'Einspruchsfrist' | 'Abgabefrist') => screen.findByRole<HTMLInputElement>('switch', { name })

/** Waits until the session has said the address is confirmed and the switch can be used. */
async function usableSwitch(name: 'Einspruchsfrist' | 'Abgabefrist'): Promise<HTMLInputElement> {
  const element = await switchOf(name)
  await waitFor(() => expect(element.disabled).toBe(false))
  return element
}

describe('ProfileRemindersSection (ADR-0118)', () => {
  it('shows both reminders off, and says what each sends and when', async () => {
    session(true)
    renderSection()
    expect((await usableSwitch('Einspruchsfrist')).checked).toBe(false)
    expect((await switchOf('Abgabefrist')).checked).toBe(false)
    expect(screen.getByTestId('profil-erinnerungen').textContent).toContain('7 Tage und 1 Tag vorher')
    expect(screen.getByTestId('profil-erinnerungen').textContent).toContain('falls du zur Abgabe verpflichtet bist')
  })

  it('switches one kind on with the decision the API records', async () => {
    session(true)
    const puts: { url: string; body: unknown }[] = []
    server.use(
      http.put(`${BASE_URL}/v1/erinnerungen/:kind/:channel`, async ({ request }) => {
        puts.push({ url: new URL(request.url).pathname, body: await request.json() })
        return HttpResponse.json(settings(true, false))
      }),
    )
    renderSection()
    fireEvent.click(await usableSwitch('Einspruchsfrist'))
    await waitFor(async () => expect((await switchOf('Einspruchsfrist')).checked).toBe(true))
    expect(puts).toEqual([{ url: '/v1/erinnerungen/objection-deadline/email', body: { enabled: true } }])
    expect((await switchOf('Abgabefrist')).checked).toBe(false)
  })

  it('says so when the switch did not save, and keeps the recorded state', async () => {
    session(true)
    server.use(http.put(`${BASE_URL}/v1/erinnerungen/:kind/:channel`, () => HttpResponse.json({ message: 'down' }, { status: 503 })))
    renderSection()
    fireEvent.click(await usableSwitch('Abgabefrist'))
    expect((await screen.findByTestId('profil-erinnerungen-fehler')).textContent).toBe('Die Einstellung wurde nicht gespeichert. Versuche es noch einmal.')
    await waitFor(async () => expect((await switchOf('Abgabefrist')).checked).toBe(false))
  })

  it('cannot be switched on before the address is confirmed, and says why', async () => {
    session(false)
    renderSection()
    expect(await screen.findByTestId('profil-erinnerungen-unbestaetigt')).toBeTruthy()
    expect((await switchOf('Einspruchsfrist')).disabled).toBe(true)
    expect((await switchOf('Abgabefrist')).disabled).toBe(true)
  })

  it('never shows the reminders as off when they could not be read', async () => {
    session(true)
    server.use(http.get(`${BASE_URL}/v1/erinnerungen`, () => HttpResponse.json({ message: 'down' }, { status: 500 })))
    renderSection()
    expect(await screen.findByTestId('profil-erinnerungen-ladefehler')).toBeTruthy()
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
