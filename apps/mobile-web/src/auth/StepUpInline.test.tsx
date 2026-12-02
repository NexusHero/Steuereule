// The step-up of an account with 2FA (review of PR #617): `/verify-password` refuses a password alone with
// 403 SECOND_FACTOR_REQUIRED. The dialog must not loop on the password; it signs in again in place with the
// password and the second factor, like an account without a password does (WEB-50), and then retries.
import { describe, it, expect, vi } from 'vitest'
import { useState, type ReactNode } from 'react'
import { Text } from 'react-native'
import { http, HttpResponse } from 'msw'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { createAppAuthClient } from './auth-client'
import { AuthClientProvider } from './AuthClientProvider'
import { StepUpInline } from './StepUpInline'
import { useAccountSession } from './useAccountSession'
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

  // Found in the browser gates of 2026-12-02: between the password and the code the browser holds no session
  // (better-auth swaps the cookie for the challenge). The shell read that as "signed out" and opened the sign-in,
  // taking the dialog away before the code could be entered.
  describe('the session while the code is asked for', () => {
    // Every state the app was shown, in order: a screen is rebuilt on anything but "signed-in" (RequiresAccount, DeviceScreen).
    let shown: string[] = []
    function Status() {
      const { status } = useAccountSession().state
      shown.push(status)
      return <Text testID="status">{status}</Text>
    }
    function Screen({ onConfirmed }: { readonly onConfirmed: () => void }) {
      const [open, setOpen] = useState(true)
      return (
        <>
          <Status />
          {open ? <StepUpInline testID={ID} onConfirmed={onConfirmed} onCancel={() => setOpen(false)} /> : null}
        </>
      )
    }

    /** The server as the browser sees it: a session, none during the challenge, a new one after the code. */
    function serverWithChallenge() {
      const seen = { session: 'first' as 'first' | 'none' | 'second', readsWithoutSession: 0, readsOfSecond: 0 }
      passwordAccount()
      server.use(
        http.post(`${BASE_URL}/api/auth/verify-password`, () => HttpResponse.json({ code: 'SECOND_FACTOR_REQUIRED', message: 'x' }, { status: 403 })),
        http.get(`${BASE_URL}/api/auth/get-session`, () => {
          if (seen.session === 'none') {
            seen.readsWithoutSession += 1
            return HttpResponse.json(null)
          }
          if (seen.session === 'second') seen.readsOfSecond += 1
          return HttpResponse.json({ session: { id: seen.session }, user: { id: 'u1', email: 'kim@beispiel.de', twoFactorEnabled: true } })
        }),
        http.post(`${BASE_URL}/api/auth/sign-in/email`, () => {
          seen.session = 'none'
          return HttpResponse.json({ twoFactorRedirect: true, twoFactorMethods: ['totp'] })
        }),
        http.post(`${BASE_URL}/api/auth/two-factor/verify-totp`, () => {
          seen.session = 'second'
          return HttpResponse.json({ token: 'fresh', user: { id: 'u1' } })
        }),
      )
      return seen
    }

    async function upToTheCode(seen: { readsWithoutSession: number }) {
      await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('signed-in'))
      shown = []
      await enterPassword()
      fireEvent.click(await screen.findByTestId(`${ID}-ohne-passwort-zweiter-faktor-anmelden`))
      await screen.findByTestId(`${ID}-ohne-passwort-zweiter-faktor-eingabe`)
      // The client has read that there is no session now.
      await waitFor(() => expect(seen.readsWithoutSession).toBeGreaterThan(0))
    }

    it('stays signed in through the challenge and after the code', async () => {
      const seen = serverWithChallenge()
      const onConfirmed = vi.fn()
      renderWithQuery(wrap(<Screen onConfirmed={onConfirmed} />))
      await upToTheCode(seen)
      expect(screen.getByTestId('status').textContent).toBe('signed-in')

      fireEvent.change(screen.getByTestId(`${ID}-ohne-passwort-zweiter-faktor-eingabe`), { target: { value: '123456' } })
      fireEvent.click(screen.getByTestId(`${ID}-ohne-passwort-zweiter-faktor-bestaetigen`))
      await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1))
      // The new session is read after the code; the hold ends with it, and the app never saw anything else.
      await waitFor(() => expect(seen.readsOfSecond).toBeGreaterThan(0))
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(screen.getByTestId('status').textContent).toBe('signed-in')
      expect(new Set(shown)).toEqual(new Set(['signed-in']))
    })

    it('shows the truth once the dialog is left without the code: signed out', async () => {
      const seen = serverWithChallenge()
      renderWithQuery(wrap(<Screen onConfirmed={() => {}} />))
      await upToTheCode(seen)

      fireEvent.click(screen.getByTestId(`${ID}-abbrechen`))
      await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('signed-out'))
    })
  })
})
