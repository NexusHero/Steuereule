// The step-up of an account with 2FA (review of PR #617): `/verify-password` refuses a password alone with
// 403 SECOND_FACTOR_REQUIRED. The dialog must not loop on the password; it signs in again in place with the
// password and the second factor, like an account without a password does (WEB-50), and then retries.
import { describe, it, expect, vi } from 'vitest'
import type { ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { createAppAuthClient } from './auth-client'
import { AuthClientProvider } from './AuthClientProvider'
import { StepUpInline } from './StepUpInline'
import { server } from '../../test/test-msw-server'
import { renderWithQuery } from '../../test/test-render'

const BASE_URL = 'http://localhost:3000'
const ID = 'probe'

function wrap(children: ReactNode) {
  return <AuthClientProvider client={createAppAuthClient(BASE_URL)}>{children}</AuthClientProvider>
}

function passwordAccount() {
  server.use(
    http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'credential' }])),
    http.get(`${BASE_URL}/api/auth/passkey/list-user-passkeys`, () => HttpResponse.json([])),
  )
}

async function enterPassword() {
  fireEvent.change(await screen.findByTestId(`${ID}-passwort`), { target: { value: 'a-fine-strong-password-1' } })
  fireEvent.click(screen.getByTestId(`${ID}-bestaetigen`))
}

describe('StepUpInline', () => {
  it('retries the action once the password is accepted', async () => {
    passwordAccount()
    server.use(http.post(`${BASE_URL}/api/auth/verify-password`, () => HttpResponse.json({ status: true })))
    const onConfirmed = vi.fn()
    renderWithQuery(wrap(<StepUpInline testID={ID} onConfirmed={onConfirmed} onCancel={() => {}} />))
    await enterPassword()
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1))
    expect(screen.queryByTestId(`${ID}-ohne-passwort-zweiter-faktor`)).toBeNull()
  })

  it('switches to signing in again on SECOND_FACTOR_REQUIRED, instead of an error, and retries after the code', async () => {
    passwordAccount()
    const signIns: unknown[] = []
    const codes: unknown[] = []
    server.use(
      http.post(`${BASE_URL}/api/auth/verify-password`, () =>
        HttpResponse.json({ code: 'SECOND_FACTOR_REQUIRED', message: 'Bestätige mit deinem zweiten Faktor: melde dich dafür kurz neu an.' }, { status: 403 }),
      ),
      http.get(`${BASE_URL}/api/auth/get-session`, () => HttpResponse.json({ session: { id: 's1' }, user: { id: 'u1', email: 'kim@beispiel.de', twoFactorEnabled: true } })),
      http.post(`${BASE_URL}/api/auth/sign-in/email`, async ({ request }) => {
        signIns.push(await request.json())
        return HttpResponse.json({ twoFactorRedirect: true, twoFactorMethods: ['totp'] })
      }),
      http.post(`${BASE_URL}/api/auth/two-factor/verify-totp`, async ({ request }) => {
        codes.push(await request.json())
        return HttpResponse.json({ token: 'fresh', user: { id: 'u1' } })
      }),
    )
    const onConfirmed = vi.fn()
    renderWithQuery(wrap(<StepUpInline testID={ID} onConfirmed={onConfirmed} onCancel={() => {}} />))
    await enterPassword()

    expect(await screen.findByTestId(`${ID}-ohne-passwort-zweiter-faktor`)).toBeTruthy()
    expect(screen.getByText(/mit einem zweiten Faktor geschützt/)).toBeTruthy()
    expect(screen.queryByTestId(`${ID}-passwort`)).toBeNull()
    expect(screen.queryByText('Das hat nicht geklappt. Prüf die Verbindung und versuch es noch einmal.')).toBeNull()
    expect(onConfirmed).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId(`${ID}-ohne-passwort-zweiter-faktor-anmelden`))
    fireEvent.change(await screen.findByTestId(`${ID}-ohne-passwort-zweiter-faktor-eingabe`), { target: { value: '123456' } })
    fireEvent.click(screen.getByTestId(`${ID}-ohne-passwort-zweiter-faktor-bestaetigen`))

    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1))
    expect(signIns).toEqual([{ email: 'kim@beispiel.de', password: 'a-fine-strong-password-1' }])
    expect(codes).toEqual([expect.objectContaining({ code: '123456' })])
  })
})
