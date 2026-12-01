// The security screen recommends the authenticator app (TOTP) until it is on. Only TOTP protects the sign-in with
// e-mail and password: a passkey is an additional, phishing-resistant way to sign in, and the password keeps working
// beside it (better-auth: the twoFactor and passkey plugins are independent). So a passkey does not end the
// recommendation, and the text says what each one does.
import { describe, it, expect } from 'vitest'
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
