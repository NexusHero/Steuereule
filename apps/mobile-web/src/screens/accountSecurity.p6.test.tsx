// P6 of the beta review on the web: the states around registration, sign-in and step-up.
//   WEB-4  the account wall says „Bestätige deine E-Mail“ after a registration, no second „Konto anlegen“.
//   WEB-5  the verification link lands on „bestätigt, jetzt anmelden“, an expired one says so.
//   WEB-8  a sign-out of its own and a password change in the app.
//   WEB-50 an account without a password confirms with its passkey instead.
//   API-3  Person B is asked to agree to a year; Person A sees that it waits.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { createAppAuthClient } from '../auth/auth-client'
import { AuthClientProvider } from '../auth/AuthClientProvider'
import { server } from '../../test/test-msw-server'
import { AccountWallScreen } from './funnel/KontoWandScreen'
import { LoginScreen } from './login/public/LoginScreen'
import { SignOutSection } from './profile/SignOutSection'
import { ChangePasswordSection } from './security/ChangePasswordSection'
import { StepUpChoices } from '../auth/StepUpOptions'
import { PartnerYearConsent } from '../household/PartnerYearConsent'
import { clearPendingVerification, readPendingVerification, rememberPendingVerification } from '../auth/pendingVerification'
import { renderWithQuery } from '../../test/test-render'

it('directs a business to the ELSTER guide even with electronic filing enabled', async () => {
  server.use(http.get('*/v1/capabilities', () => HttpResponse.json({ runningTaxYear: 2026, selbststaendig: true, elsterAbgabe: true })))
  renderWithQuery(wrap(<AccountWallScreen path="ch" job="Beides" taxYear={2025}
    onRegister={() => {}} onLogin={() => {}} onLater={() => {}} />))
  expect(await screen.findByText(/Ausfüllhilfe.*Mein ELSTER/)).toBeTruthy()
  expect(screen.queryByText(/Vor einer elektronischen Abgabe/)).toBeNull()
})

it('limits the plan to the selected year and offers a copy before creating an account', async () => {
  server.use(http.get('*/v1/capabilities', () => HttpResponse.json({ runningTaxYear: 2026, selbststaendig: false, elsterAbgabe: false })))
  const plan = (taxYear: number) => wrap(<AccountWallScreen path="ch" job="Beides" taxYear={taxYear}
    onRegister={() => {}} onLogin={() => {}} onLater={() => {}} />)
  const { rerender } = renderWithQuery(plan(2026))
  expect(await screen.findByText(/2026.*vorbereiten/)).toBeTruthy()
  expect(await screen.findByText(/Betrieb.*nicht freigeschaltet/)).toBeTruthy()
  rerender(plan(2025))
  expect(screen.getByText(/2025.*amtliche Formulare/)).toBeTruthy()
  expect(screen.getByText(/Plan speichern/)).toBeTruthy()
  rerender(plan(2023))
  expect(screen.getByText(/2023.*kein Formulardruck/)).toBeTruthy()
})

it('updates the plan when only children or the second occupation changes', () => {
  const plan = (kinder: string, partnerJob: string) => wrap(
    <AccountWallScreen path="angestellte" job="Beides"
      household={{ familienstand: 'Verheiratet', kinder, 'partner-job': partnerJob, 'partner-ausland': 'Ja, in die Schweiz' }}
      onRegister={() => {}} onLogin={() => {}} onLater={() => {}} />,
  )
  const { rerender } = renderWithQuery(plan('1 Kind', 'Beides'))
  expect(screen.getByText(/Betreuungskosten/)).toBeTruthy()
  expect(screen.getByText(/Betrieb der zweiten Person/)).toBeTruthy()
  expect(screen.getByText(/Lohnausweis der zweiten Person/)).toBeTruthy()
  rerender(plan('Nein', 'Selbstständig'))
  expect(screen.queryByText(/Betreuungskosten/)).toBeNull()
  expect(screen.getByText(/Betrieb der zweiten Person/)).toBeTruthy()
  expect(screen.queryByText(/Lohnausweis der zweiten Person/)).toBeNull()
  rerender(plan('Nein', 'Rente'))
  expect(screen.getByText(/Rentenbezugsmitteilung der zweiten Person/)).toBeTruthy()
  expect(screen.queryByText(/Betrieb der zweiten Person/)).toBeNull()
})

const BASE_URL = 'http://localhost:3000'

function wrap(children: ReactNode) {
  return (
    <AuthClientProvider client={createAppAuthClient(BASE_URL)}>{children}</AuthClientProvider>
  )
}

/**
 * The app's auth client, noting each plain request once its answer has come back to the caller. A test that
 * expects a screen to stay empty waits for that note first: before the answer, the screen is empty anyway.
 */
function answerRecordingClient() {
  const real = createAppAuthClient(BASE_URL)
  const answered: string[] = []
  const $fetch = async (path: string, options?: Record<string, unknown>) => {
    try {
      return await (real.$fetch as (path: string, options?: Record<string, unknown>) => Promise<unknown>)(path, options)
    } finally {
      answered.push(path)
    }
  }
  const client = new Proxy(real, { get: (target, property, receiver) => (property === '$fetch' ? $fetch : (Reflect.get(target, property, receiver) as unknown)) })
  return { client, answered }
}

beforeEach(() => clearPendingVerification())

describe('WEB-4: after a registration the wall asks to confirm the address', () => {
  it('shows „Bestätige deine E-Mail“ with the address and no second „Konto anlegen“', () => {
    rememberPendingVerification('kim@beispiel.de')
    renderWithQuery(wrap(<AccountWallScreen path="angestellte" onRegister={() => {}} onLogin={() => {}} onLater={() => {}} pendingVerificationEmail={readPendingVerification()} />))
    expect(screen.getByText('Bestätige deine E-Mail')).toBeTruthy()
    expect(screen.getByText(/kim@beispiel\.de/)).toBeTruthy()
    expect(screen.queryByText('Konto anlegen')).toBeNull()
  })

  it('separates the correction action from sign-in on the guest plan', () => {
    const edit = vi.fn()
    const login = vi.fn()
    renderWithQuery(wrap(<AccountWallScreen path="angestellte" onRegister={() => {}} onLogin={login} onEdit={edit} onLater={() => {}} />))
    const button = screen.getByTestId('konto-wand-basis')
    expect(Number.parseFloat(getComputedStyle(button).marginTop)).toBeGreaterThanOrEqual(12)
    fireEvent.click(button)
    expect(edit).toHaveBeenCalledOnce()
    expect(login).not.toHaveBeenCalled()
  })

  it('offers both ways when nothing waits', () => {
    renderWithQuery(wrap(<AccountWallScreen path="angestellte" onRegister={() => {}} onLogin={() => {}} onLater={() => {}} pendingVerificationEmail={readPendingVerification()} />))
    expect(screen.queryByText('Bestätige deine E-Mail')).toBeNull()
  })
})

describe('WEB-5: the sign-in page after the verification link', () => {
  it('says the address is confirmed', () => {
    renderWithQuery(wrap(<LoginScreen onDone={() => {}} showDeviceQr={false} emailVerified />))
    expect(screen.getByTestId('email-bestaetigt')).toBeTruthy()
  })

  it('says an expired link no longer works and how to get a new one', () => {
    renderWithQuery(wrap(<LoginScreen onDone={() => {}} showDeviceQr={false} emailVerified verificationFailed />))
    expect(screen.getByTestId('email-link-abgelaufen')).toBeTruthy()
    expect(screen.queryByTestId('email-bestaetigt')).toBeNull()
  })
})

describe('WEB-8: sign out and change the password in the app', () => {
  it('signs out with its own button', async () => {
    server.use(http.post(`${BASE_URL}/api/auth/sign-out`, () => HttpResponse.json({ success: true })))
    let signedOut = false
    renderWithQuery(wrap(<SignOutSection onSignedOut={() => (signedOut = true)} />))
    fireEvent.click(screen.getByTestId('profil-abmelden'))
    await waitFor(() => expect(signedOut).toBe(true))
  })

  it('says when signing out failed, and stays', async () => {
    server.use(http.post(`${BASE_URL}/api/auth/sign-out`, () => HttpResponse.json({}, { status: 500 })))
    let signedOut = false
    renderWithQuery(wrap(<SignOutSection onSignedOut={() => (signedOut = true)} />))
    fireEvent.click(screen.getByTestId('profil-abmelden'))
    expect(await screen.findByText(/Das Abmelden hat nicht geklappt/)).toBeTruthy()
    expect(signedOut).toBe(false)
  })

  it('changes the password with the current one and always ends the other sessions', async () => {
    let body: unknown = null
    server.use(
      http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'credential' }])),
      http.post(`${BASE_URL}/api/auth/change-password`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ token: null })
      }),
    )
    renderWithQuery(wrap(<ChangePasswordSection />))
    fireEvent.change(await screen.findByTestId('passwort-aktuell'), { target: { value: 'old-password-123' } })
    fireEvent.change(screen.getByTestId('passwort-neu'), { target: { value: 'a-new-password-456' } })
    fireEvent.change(screen.getByTestId('passwort-wiederholen'), { target: { value: 'a-new-password-456' } })
    fireEvent.click(screen.getByTestId('passwort-aendern-speichern'))
    expect(await screen.findByTestId('passwort-geaendert')).toBeTruthy()
    expect(body).toEqual({ currentPassword: 'old-password-123', newPassword: 'a-new-password-456', revokeOtherSessions: true })
  })

  it('is not offered to an account without a password', async () => {
    server.use(http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'google' }])))
    const { client, answered } = answerRecordingClient()
    renderWithQuery(<AuthClientProvider client={client}>{<ChangePasswordSection />}</AuthClientProvider>)
    // The section is empty while it does not know yet, too: the absence counts once the accounts have come back.
    await waitFor(() => expect(answered).toEqual(['/list-accounts']))
    expect(screen.queryByTestId('passwort-aendern')).toBeNull()
  })
})

describe('WEB-50: an account without a password confirms without one', () => {
  it('hides the password field and offers the passkey and the provider', async () => {
    server.use(
      http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'google' }])),
      http.get(`${BASE_URL}/api/auth/passkey/list-user-passkeys`, () => HttpResponse.json([{ id: 'pk1' }])),
    )
    renderWithQuery(wrap(<StepUpChoices onConfirmed={() => {}} testID="probe"><span>password-field</span></StepUpChoices>))
    expect(await screen.findByTestId('probe-passkey')).toBeTruthy()
    expect(screen.getByTestId('probe-google')).toBeTruthy()
    expect(screen.queryByText('password-field')).toBeNull()
  })

  it('keeps the password for an account that has one', async () => {
    server.use(
      http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'credential' }])),
      http.get(`${BASE_URL}/api/auth/passkey/list-user-passkeys`, () => HttpResponse.json([])),
    )
    renderWithQuery(wrap(<StepUpChoices onConfirmed={() => {}} testID="probe"><span>password-field</span></StepUpChoices>))
    expect(await screen.findByText('password-field')).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByTestId('probe-passkey')).toBeNull()
  })
})

describe('API-3: the year waits for Person B', () => {
  it('Person B is asked and agrees', async () => {
    let agreed = false
    server.use(
      http.post(`${BASE_URL}/v1/steuerjahre/2026/kopplung/zustimmung`, () => {
        agreed = true
        return HttpResponse.json({ filingType: 'zusammen', personBConsentPending: false, consentRequestedFromMe: false })
      }),
    )
    renderWithQuery(wrap(<PartnerYearConsent taxYear={2026} current={{ filingType: 'zusammen', personBConsentPending: true, consentRequestedFromMe: true }} onChanged={() => {}} />))
    fireEvent.click(screen.getByTestId('kopplung-zustimmen'))
    await waitFor(() => expect(agreed).toBe(true))
  })

  it('a stale session first asks for the step-up', async () => {
    server.use(
      http.post(`${BASE_URL}/v1/steuerjahre/2026/kopplung/zustimmung`, () => HttpResponse.json({ code: 'FRESH_AUTH_REQUIRED', message: 'x' }, { status: 400 })),
      http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'credential' }])),
      http.get(`${BASE_URL}/api/auth/passkey/list-user-passkeys`, () => HttpResponse.json([])),
    )
    renderWithQuery(wrap(<PartnerYearConsent taxYear={2026} current={{ filingType: 'zusammen', personBConsentPending: true, consentRequestedFromMe: true }} onChanged={() => {}} />))
    fireEvent.click(screen.getByTestId('kopplung-zustimmen'))
    expect(await screen.findByTestId('kopplung-zustimmung-stepup')).toBeTruthy()
  })

  it('Person B takes the consent back after the confirmation, with the step-up when the session is stale', async () => {
    let withdrawn = 0
    let fresh = false
    server.use(
      http.delete(`${BASE_URL}/v1/steuerjahre/2026/kopplung/zustimmung`, () => {
        if (!fresh) {
          fresh = true
          return HttpResponse.json({ code: 'FRESH_AUTH_REQUIRED', message: 'x' }, { status: 400 })
        }
        withdrawn += 1
        return HttpResponse.json({ filingType: 'zusammen', personBConsentPending: true, consentRequestedFromMe: true, consentGivenByMe: false })
      }),
      http.get(`${BASE_URL}/api/auth/list-accounts`, () => HttpResponse.json([{ providerId: 'credential' }])),
      http.get(`${BASE_URL}/api/auth/passkey/list-user-passkeys`, () => HttpResponse.json([])),
    )
    const onChanged = vi.fn()
    renderWithQuery(wrap(<PartnerYearConsent taxYear={2026} current={{ filingType: 'zusammen', personBConsentPending: false, consentRequestedFromMe: false, consentGivenByMe: true }} onChanged={onChanged} />))
    fireEvent.click(screen.getByTestId('kopplung-zustimmung-zuruecknehmen'))
    // Nothing is sent before the confirmation.
    expect(await screen.findByTestId('rueckfrage-partnerConsentWithdraw')).toBeTruthy()
    expect(withdrawn).toBe(0)
    fireEvent.click(screen.getByText('Zustimmung zurücknehmen'))
    expect(await screen.findByTestId('kopplung-zustimmung-stepup')).toBeTruthy()
    expect(withdrawn).toBe(0)
  })

  it('Person B takes the consent back once confirmed, and the screen reloads the year', async () => {
    server.use(
      http.delete(`${BASE_URL}/v1/steuerjahre/2026/kopplung/zustimmung`, () =>
        HttpResponse.json({ filingType: 'zusammen', personBConsentPending: true, consentRequestedFromMe: true, consentGivenByMe: false }),
      ),
    )
    const onChanged = vi.fn()
    renderWithQuery(wrap(<PartnerYearConsent taxYear={2026} current={{ filingType: 'zusammen', personBConsentPending: false, consentGivenByMe: true }} onChanged={onChanged} />))
    expect(screen.getByTestId('kopplung-zustimmung-gegeben')).toBeTruthy()
    fireEvent.click(screen.getByTestId('kopplung-zustimmung-zuruecknehmen'))
    fireEvent.click(await screen.findByText('Zustimmung zurücknehmen'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  })

  it('Person A sees that the year waits', () => {
    renderWithQuery(wrap(<PartnerYearConsent taxYear={2026} current={{ filingType: 'zusammen', personBConsentPending: true, consentRequestedFromMe: false }} onChanged={() => {}} />))
    expect(screen.getByTestId('kopplung-zustimmung-ausstehend')).toBeTruthy()
  })
})
