// The security screen recommends the authenticator app (TOTP) until it is on. Only TOTP protects the sign-in with
// e-mail and password: a passkey is an additional, phishing-resistant way to sign in, and the password keeps working
// beside it (better-auth: the twoFactor and passkey plugins are independent). So a passkey does not end the
// recommendation, and the text says what each one does.
import * as downloads from '../../lib/browserDownload'
import { describe, it, expect, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { createAppAuthClient } from '../../auth/auth-client'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { server } from '../../../test/test-msw-server'
import { SecurityScreen } from './SecurityScreen'
import { renderWithQuery } from '../../../test/test-render'

const BASE_URL = 'http://localhost:3000'

function session(twoFactorEnabled: boolean) {
  const now = new Date().toISOString()
  return {
    user: { id: 'user-1', email: 'anna@example.com', emailVerified: true, name: 'Anna Beispiel', twoFactorEnabled, createdAt: now, updatedAt: now },
    session: { id: 'session-1', userId: 'user-1', token: 'tok', createdAt: now, updatedAt: now, expiresAt: now },
  }
}

function renderSecurity(language: 'de' | 'en' = 'de') {
  return renderWithQuery(
    <AuthClientProvider client={createAppAuthClient(BASE_URL)}>
      <SecurityScreen onBack={() => {}} />
    </AuthClientProvider>,
    { language },
  )
}

const PASSKEY = { id: 'pk-1', name: 'Laptop', createdAt: new Date().toISOString() }

describe('SecurityScreen — second-factor recommendation', () => {
  it('recommends the authenticator app while it is off, and says what a passkey does and does not do', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))))
    renderSecurity()
    const card = await screen.findByTestId('sicherheit-empfehlung-zweiter-faktor')
    expect(card.textContent).toContain('Wir empfehlen die Zwei-Faktor-Anmeldung')
    expect(card.textContent).toContain('ein gestohlenes Passwort allein reicht dann nicht')
    expect(card.textContent).toContain('Die Anmeldung mit Passwort bleibt daneben möglich')
    // No statement about data the account may not hold (religion is an optional answer).
    expect(card.textContent).not.toMatch(/Religion/)
    expect(screen.getByTestId('empfehlung-passkey')).toBeTruthy()
    expect(screen.getByTestId('empfehlung-authenticator')).toBeTruthy()
  })

  it('says the same in English', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))))
    renderSecurity('en')
    const card = await screen.findByTestId('sicherheit-empfehlung-zweiter-faktor')
    expect(card.textContent).toContain('We recommend two-factor sign-in')
  })

  it('is gone once the authenticator app is set up', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(session(true))))
    renderSecurity()
    await screen.findByText('Aktiv')
    await screen.findByText('Passkeys')
    await waitFor(() => expect(screen.queryByText('Wird geladen …')).toBeNull())
    expect(screen.queryByTestId('sicherheit-empfehlung-zweiter-faktor')).toBeNull()
  })

  // A passkey does not protect the password sign-in, so the recommendation stays; it no longer offers a passkey.
  it('stays while only a passkey exists, and then offers the authenticator app alone', async () => {
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
      http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    )
    renderSecurity()
    await screen.findByText('Laptop')
    expect(screen.getByTestId('sicherheit-empfehlung-zweiter-faktor')).toBeTruthy()
    expect(screen.getByTestId('empfehlung-authenticator')).toBeTruthy()
    expect(screen.queryByTestId('empfehlung-passkey')).toBeNull()
  })

  it('depends on the TOTP state only, also while the passkey list could not be read', async () => {
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
      http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json({ message: 'down' }, { status: 503 })),
    )
    renderSecurity()
    await screen.findByTestId('passkey-liste-erneut')
    expect(screen.getByTestId('sicherheit-empfehlung-zweiter-faktor')).toBeTruthy()
    expect(screen.queryByTestId('empfehlung-passkey')).toBeNull()
  })

  it('"Authenticator-App einrichten" starts the TOTP setup with the password step', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))))
    renderSecurity()
    fireEvent.click(await screen.findByTestId('empfehlung-authenticator'))
    expect(await screen.findByTestId('zweifaktor-passwort')).toBeTruthy()
    expect(screen.getByText('Passwort bestätigen')).toBeTruthy()
  })

  it('"Passkey einrichten" starts adding a passkey', async () => {
    let optionsCalls = 0
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
      http.get('*/api/auth/passkey/generate-register-options', () => {
        optionsCalls += 1
        return HttpResponse.json({ code: 'FRESH_AUTH_REQUIRED', message: 'step-up' }, { status: 403 })
      }),
    )
    renderSecurity()
    fireEvent.click(await screen.findByTestId('empfehlung-passkey'))
    await waitFor(() => expect(optionsCalls).toBe(1))
  })
})

it('recommends an independent passkey and warns before an offline key expires', async () => {
  server.use(
    http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
    http.get('*/api/auth/list-accounts', () => HttpResponse.json([])),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    http.post('*/api/auth/enrol/key/status', () => HttpResponse.json({ expiresAt: new Date(Date.now() + 86400000).toISOString() })),
  )
  renderSecurity()
  expect(await screen.findByText(/zweiten Passkey/)).toBeTruthy()
  expect(await screen.findByText(/läuft bald ab/)).toBeTruthy()
  expect(screen.getByText('Schlüssel erneuern')).toBeTruthy()
})

it('renews only after explicit confirmation and discards a cancelled proposal', async () => {
  const expiry = new Date(Date.now() + 86400000 * 365).toISOString()
  const key = 'abcd-efab-cdef-abcd-efab-cdef-abcd-efab'
  const changes: unknown[] = []
  server.use(
    http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
    http.get('*/api/auth/list-accounts', () => HttpResponse.json([])),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    http.post('*/api/auth/enrol/key/status', () => HttpResponse.json({ expiresAt: expiry })),
    http.post('*/api/auth/enrol/key/prepare', () => HttpResponse.json({ key })),
    http.post('*/api/auth/enrol/key/replace', async ({ request }) => {
      changes.push(await request.json())
      return HttpResponse.json({ expiresAt: expiry })
    }),
  )
  renderSecurity()
  fireEvent.click(await screen.findByText('Schlüssel erneuern'))
  await screen.findByText(key)
  const download = vi.spyOn(downloads, 'triggerBrowserDownload').mockImplementationOnce(() => { throw Error('unavailable') }).mockImplementation(() => {})
  try {
    fireEvent.click(screen.getByText('Als Datei'))
    await screen.findByText('Schlüssel markieren und manuell sichern.')
    fireEvent.click(screen.getByText('Als Datei'))
    expect(download).toHaveBeenLastCalledWith(expect.any(Blob), expect.stringMatching(/^SteuerEule-Recovery-.*\.txt$/))
  } finally { download.mockRestore() }
  fireEvent.click(screen.getByText('Abbrechen'))
  expect(screen.queryByText(key)).toBeNull()
  expect(changes).toHaveLength(0)
  fireEvent.click(screen.getByText('Schlüssel erneuern'))
  fireEvent.click(await screen.findByText('Gespeichert und bisherigen Schlüssel ersetzen'))
  await screen.findByText('Neuer Schlüssel aktiviert. Der bisherige ist ungültig.')
  expect(changes).toEqual([{ userId: 'user-1', key }])
  expect(screen.queryByText(key)).toBeNull()
})

it('offers device confirmation when renewal requires a recent passkey sign-in', async () => {
  server.use(
    http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
    http.get('*/api/auth/list-accounts', () => HttpResponse.json([])),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    http.post('*/api/auth/enrol/key/status', () => HttpResponse.json({ expiresAt: null })),
    http.post('*/api/auth/enrol/key/prepare', () => HttpResponse.json({ code: 'PASSKEY_REQUIRED' }, { status: 403 })),
  )
  renderSecurity()
  fireEvent.change(await screen.findByPlaceholderText('xxxx-xxxx-…'), { target: { value: 'abcd-efab-cdef-abcd-efab-cdef-abcd-efab' } })
  fireEvent.click(screen.getByText('Schlüssel erneuern'))
  expect(await screen.findByTestId('recovery-confirm-passkey')).toBeTruthy()
})

it.each(['apple', 'google'])('shows the provider recovery route for %s accounts with a supplemental passkey', async providerId => {
  server.use(
    http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
    http.get('*/api/auth/list-accounts', () => HttpResponse.json([{ providerId }])),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    http.post('*/api/auth/enrol/key/status', () => HttpResponse.json({ expiresAt: null, providerRetired: false })),
  )
  renderSecurity()
  await screen.findByText('Laptop')
  expect(await screen.findByText(/Wiederherstellung bei deinem Anbieter/)).toBeTruthy()
  expect(screen.queryByTestId('zweifaktor-einrichten')).toBeNull()
  expect(screen.queryByText('Wiederherstellungsschlüssel')).toBeNull()
})

it('explains provider retirement and activates passkey-only access after mailbox and backup confirmation', async () => {
  const key = 'abcd-efab-cdef-abcd-efab-cdef-abcd-efab'
  const changes: unknown[] = []
  server.use(
    http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
    http.get('*/api/auth/list-accounts', () => HttpResponse.json([{ providerId: 'apple' }])),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    http.post('*/api/auth/enrol/key/status', () => HttpResponse.json({ expiresAt: null, providerRetired: false })),
    http.post('*/api/auth/enrol/key/prepare', () => HttpResponse.json({ key })),
    http.post('*/api/auth/enrol/key/replace', async ({ request }) => {
      const body = await request.json() as { code: string }
      if (body.code !== '01234567') return HttpResponse.json({ code: 'INVALID' }, { status: 400 })
      changes.push(body)
      return HttpResponse.json({ expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(), providerRetired: true })
    }),
  )
  renderSecurity()
  fireEvent.click(await screen.findByText('Wechsel vorbereiten'))
  await screen.findByText(key)
  fireEvent.click(screen.getByText('Sicherung prüfen'))
  expect(screen.queryByText(key)).toBeNull()
  const activate = screen.getByText('Schlüssel gesichert und Anbieter-Anmeldung deaktivieren')
  fireEvent.click(activate)
  expect(changes).toHaveLength(0)
  fireEvent.change(screen.getByPlaceholderText('00000000'), { target: { value: '88888888' } })
  fireEvent.change(screen.getByPlaceholderText('xxxx'), { target: { value: 'efab' } })
  fireEvent.click(activate)
  await screen.findByText(/Prüfe den Code/)
  expect(changes).toHaveLength(0)
  fireEvent.change(screen.getByPlaceholderText('00000000'), { target: { value: '01234567' } })
  fireEvent.click(activate)
  await screen.findByText('Die Anmeldung mit Google oder Apple ist deaktiviert.')
  expect(changes).toEqual([{ userId: 'user-1', key, code: '01234567', migrate: true }])
  expect(screen.getByText('Schlüssel erneuern')).toBeTruthy()
})

it.each([403, 503])('retries status and reports an interrupted replacement with HTTP %s', async status => {
  const key = 'abcd-efab-cdef-abcd-efab-cdef-abcd-efab'
  let attempts = 0
  server.use(
    http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
    http.get('*/api/auth/list-accounts', () => HttpResponse.json([])),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([PASSKEY])),
    http.post('*/api/auth/enrol/key/status', () => ++attempts === 1
      ? HttpResponse.json({}, { status: 503 }) : HttpResponse.json({ expiresAt: new Date(Date.now() + 86400000).toISOString(), revision: attempts > 2 ? 'new' : 'old' })),
    http.post('*/api/auth/enrol/key/prepare', () => HttpResponse.json({ key, revision: 'new' })),
    http.post('*/api/auth/enrol/key/replace', () => HttpResponse.json({}, { status })),
  )
  renderSecurity()
  fireEvent.click(await screen.findByText('Erneut prüfen'))
  fireEvent.click(await screen.findByText('Schlüssel erneuern'))
  fireEvent.click(await screen.findByText('Gespeichert und bisherigen Schlüssel ersetzen'))
  await screen.findByText(status === 403 ? /Bestätigungszeit ist abgelaufen/ : /Bewahre beide Schlüssel/)
  expect(Boolean(screen.queryByText(key))).toBe(status === 503)
  expect(screen.queryByText(/Neuer Schlüssel aktiviert/)).toBeNull()
  if (status === 503) {
    fireEvent.click(screen.getByText('Erneut prüfen'))
    await screen.findByText(/Neuer Schlüssel aktiviert/)
    expect(screen.queryByText(key)).toBeNull()
  }
})
