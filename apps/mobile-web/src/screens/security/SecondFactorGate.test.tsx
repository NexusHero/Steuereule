// ADR-0117 — a second factor is mandatory for an account that signs in with a password. The server refuses such an
// account without one on every data route; this gate is what the person sees instead of a screen full of errors:
// the setup, and the app again as soon as the factor is on. MSW-backed, like SecurityScreen.test.tsx.
import { describe, it, expect } from 'vitest'
import { http, HttpResponse } from 'msw'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { createAppAuthClient } from '../../auth/auth-client'
import { AuthClientProvider } from '../../auth/AuthClientProvider'
import { server } from '../../../test/test-msw-server'
import { renderWithQuery } from '../../../test/test-render'
import { SecondFactorGate } from './SecondFactorGate'

const BASE_URL = 'http://localhost:3000'
const TOTP_URI = 'otpauth://totp/SteuerEule:anna@example.com?secret=ABCDEFGHIJKLMNOP&issuer=SteuerEule'

function session(twoFactorEnabled: boolean) {
  return {
    user: { id: 'user-1', email: 'anna@example.com', emailVerified: true, name: 'Anna', twoFactorEnabled, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    session: { id: 'session-1', userId: 'user-1', token: 'tok', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), expiresAt: new Date().toISOString() },
  }
}

const status = (body: { required: boolean; enabled: boolean }) => http.get('*/v1/account/second-factor', () => HttpResponse.json(body))

function renderGate() {
  return renderWithQuery(
    <AuthClientProvider client={createAppAuthClient(BASE_URL)}>
      <SecondFactorGate>
        <span>die App</span>
      </SecondFactorGate>
    </AuthClientProvider>,
  )
}

describe('SecondFactorGate', () => {
  it('shows the app at once to an account that has its second factor, and asks the server nothing', async () => {
    let asked = false
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(true))),
      http.get('*/v1/account/second-factor', () => {
        asked = true
        return HttpResponse.json({ required: true, enabled: true })
      }),
    )
    renderGate()
    await screen.findByText('die App')
    expect(screen.queryByTestId('zweifaktor-pflicht')).toBeNull()
    expect(asked).toBe(false)
  })

  it('shows the app to an account that only signs in through a provider (the server does not ask it)', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))), status({ required: false, enabled: false }))
    renderGate()
    await screen.findByText('die App')
  })

  it('shows the app to someone who is not signed in, and asks the server nothing about a factor', async () => {
    let asked = false
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(null)),
      http.get('*/v1/account/second-factor', () => {
        asked = true
        return HttpResponse.json({ required: true, enabled: false })
      }),
    )
    renderGate()
    await screen.findByText('die App')
    expect(asked).toBe(false)
  })

  it('leaves the decision to the server when the status cannot be read: the app is shown, its calls are refused there', async () => {
    server.use(http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))), http.get('*/v1/account/second-factor', () => HttpResponse.json({}, { status: 500 })))
    renderGate()
    await screen.findByText('die App')
  })

  it('holds the app back from an account without the factor, says why in German and walks through the setup', async () => {
    let enabled = false
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(enabled))),
      http.get('*/v1/account/second-factor', () => HttpResponse.json({ required: true, enabled })),
      http.post('*/api/auth/two-factor/enable', () => HttpResponse.json({ totpURI: TOTP_URI, backupCodes: ['111-222'] })),
      http.post('*/api/auth/two-factor/verify-totp', () => {
        enabled = true
        return HttpResponse.json({ user: session(true).user, token: 'tok' })
      }),
    )
    renderGate()

    await screen.findByTestId('zweifaktor-pflicht')
    expect(screen.queryByText('die App')).toBeNull()
    expect(screen.getByText(/zweiter Faktor/i)).toBeTruthy()

    fireEvent.change(await screen.findByTestId('zweifaktor-passwort'), { target: { value: 'correct-password' } })
    fireEvent.click(screen.getByText('Weiter'))
    await screen.findByTestId('zweifaktor-qr-wrapper')
    expect(screen.queryByText(TOTP_URI)).toBeNull()
    expect(screen.queryByTestId('zweifaktor-backup-codes')).toBeNull()
    fireEvent.click(screen.getByTestId('zweifaktor-manual'))
    expect(screen.getByText('ABCD EFGH IJKL MNOP')).toBeTruthy()
    fireEvent.click(screen.getByTestId('zweifaktor-reveal-codes'))
    fireEvent.click(screen.getByTestId('zweifaktor-saved'))
    fireEvent.change(screen.getByTestId('zweifaktor-code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByText('Code bestätigen'))

    await screen.findByText('die App')
    await waitFor(() => expect(screen.queryByTestId('zweifaktor-pflicht')).toBeNull())
  })

  it('shows that it is loading while the server has not said yet, and holds the app back until then', async () => {
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
      // The status never arrives within this test.
      http.get('*/v1/account/second-factor', () => new Promise<never>(() => {})),
    )
    renderGate()
    expect(await screen.findByText('Wird geladen …')).toBeTruthy()
    expect(screen.queryByText('die App')).toBeNull()
    expect(screen.queryByTestId('zweifaktor-pflicht')).toBeNull()
  })

  it('says when signing out was refused, and stays on the set-up', async () => {
    let attempts = 0
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
      status({ required: true, enabled: false }),
      http.post('*/api/auth/sign-out', () => {
        attempts += 1
        return HttpResponse.json({}, { status: 500 })
      }),
    )
    renderGate()
    fireEvent.click(await screen.findByTestId('zweifaktor-pflicht-abmelden'))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Das Abmelden hat nicht geklappt. Prüf die Verbindung und versuch es noch einmal.')
    expect(attempts).toBe(1)
    expect(screen.getByTestId('zweifaktor-pflicht').contains(alert)).toBe(true)
    expect(screen.queryByText('die App')).toBeNull()
  })

  it('lets the person sign out instead', async () => {
    let signedOut = false
    server.use(
      http.get('*/api/auth/get-session', () => HttpResponse.json(session(false))),
      status({ required: true, enabled: false }),
      http.post('*/api/auth/sign-out', () => {
        signedOut = true
        return HttpResponse.json({ success: true })
      }),
    )
    renderGate()
    fireEvent.click(await screen.findByTestId('zweifaktor-pflicht-abmelden'))
    await waitFor(() => expect(signedOut).toBe(true))
  })
})
