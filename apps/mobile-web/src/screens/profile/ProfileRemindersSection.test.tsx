// ADR-0118 §4: the reminders are switched per kind in the profile, off until switched on, and only for a confirmed address.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { createAppAuthClient } from '../../auth/auth-client'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { ProfileRemindersSection } from './ProfileRemindersSection'

const BASE_URL = 'http://localhost:3000'

const webPush = vi.hoisted(() => ({ supported: false, result: 'subscribed' as 'subscribed' | 'denied' | 'unsupported', subscribe: vi.fn() }))
vi.mock('../../lib/webPush/webPush', () => ({
  browserSupportsWebPush: () => webPush.supported,
  webPushManager: { subscribe: (key: string) => (webPush.subscribe(key), Promise.resolve(webPush.result)), unsubscribe: async () => undefined },
}))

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
    expect(screen.getByTestId('profil-erinnerungen').textContent).toContain('Wähle pro Frist, wie du erinnert wirst')
    // When each one comes is a tap away, not five paragraphs between the switches.
    expect(screen.getByTestId('profil-erinnerungen').textContent).not.toContain('falls du zur Abgabe verpflichtet bist')
    fireEvent.click(screen.getByTestId('profil-erinnerungen-erklaerung'))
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

  it('has rows for the new kinds, on e-mail', async () => {
    session(true)
    renderSection()
    await usableSwitch('Einspruchsfrist')
    for (const name of ['Vorauszahlung', 'Ablauf des Freibetrags', 'Lohnsteuerbescheinigung']) {
      expect(await screen.findByRole('switch', { name })).toBeTruthy()
    }
  })

  it('offers no push switch in a browser without web push, or without a server key', async () => {
    session(true)
    webPush.supported = true
    server.use(http.get(`${BASE_URL}/v1/web-push-subscriptions/public-key`, () => HttpResponse.json({ publicKey: null })))
    renderSection()
    await usableSwitch('Einspruchsfrist')
    expect(screen.queryByTestId('profil-erinnerung-objection-deadline-web-push')).toBeNull()
    expect(screen.queryByTestId('profil-erinnerung-objection-deadline-push')).toBeNull()
    webPush.supported = false
  })

  it('subscribes the browser, then records the web-push consent', async () => {
    session(true)
    webPush.supported = true
    webPush.result = 'subscribed'
    const puts: string[] = []
    server.use(
      http.get(`${BASE_URL}/v1/web-push-subscriptions/public-key`, () => HttpResponse.json({ publicKey: 'BKEY' })),
      http.put(`${BASE_URL}/v1/erinnerungen/:kind/:channel`, ({ request }) => {
        puts.push(new URL(request.url).pathname)
        return HttpResponse.json({ settings: [{ kind: 'objection-deadline', channel: 'web-push', enabled: true }] })
      }),
    )
    renderSection()
    await usableSwitch('Einspruchsfrist')
    fireEvent.click(await screen.findByRole('switch', { name: 'Einspruchsfrist: Push im Browser' }))
    await waitFor(() => expect(puts).toEqual(['/v1/erinnerungen/objection-deadline/web-push']))
    expect(webPush.subscribe).toHaveBeenCalledWith('BKEY')
    webPush.supported = false
  })

  it('says so and records nothing when the browser permission is denied', async () => {
    session(true)
    webPush.supported = true
    webPush.result = 'denied'
    let recorded = false
    server.use(
      http.get(`${BASE_URL}/v1/web-push-subscriptions/public-key`, () => HttpResponse.json({ publicKey: 'BKEY' })),
      http.put(`${BASE_URL}/v1/erinnerungen/:kind/:channel`, () => ((recorded = true), HttpResponse.json({ settings: [] }))),
    )
    renderSection()
    await usableSwitch('Einspruchsfrist')
    fireEvent.click(await screen.findByRole('switch', { name: 'Abgabefrist: Push im Browser' }))
    expect((await screen.findByTestId('profil-erinnerungen-web-push-denied')).textContent).toContain('blockiert')
    expect(recorded).toBe(false)
    webPush.supported = false
  })
})
