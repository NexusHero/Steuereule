import * as clipboard from '../lib/copyToClipboard'
import * as downloads from '../lib/browserDownload'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { AuthClientProvider } from './AuthClientProvider'
import type { AppAuthClient } from './auth-client'
import { LoginScreen } from '../screens/login/public/LoginScreen'
import { RegistrationScreen } from '../screens/RegistrationScreen'
import { renderWithQuery } from '../../test/test-render'
import { canEnrolPasskey } from './PasskeyEnrolment'
import { createAppAuthClient } from './auth-client'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderEntry(recover = false) {
  vi.stubGlobal('PublicKeyCredential', vi.fn())
  vi.stubGlobal('isSecureContext', true)
  const onDone = vi.fn()
  const send = vi.fn().mockResolvedValue({ data: { requestId: 'test-request' } })
  const check = vi.fn().mockResolvedValue({ data: { nonce: 'one-use', recoveryKey: 'offline-example' } })
  const addPasskey = vi.fn().mockResolvedValue({ data: { id: 'key' } })
  const base = createAppAuthClient('http://localhost:3000')
  const client = new Proxy(base, {
    get(target, key) {
      if (key === 'passkey') return { addPasskey }
      if (key === '$fetch')
        return (url: string, opts: unknown) =>
          url === '/enrol/request' ? send(opts) : url === '/enrol/confirm' ? check(opts) : target.$fetch(url)
      return Reflect.get(target, key)
    },
  }) as AppAuthClient
  renderWithQuery(
    <AuthClientProvider client={client}>
      {recover ? <LoginScreen onDone={onDone} showDeviceQr={false} /> : <RegistrationScreen onDone={onDone} onLogin={vi.fn()} />}
    </AuthClientProvider>,
    { language: 'de' },
  )
  if (recover) {
    expect(screen.queryByText('Passkey verloren?')).toBeNull()
    click('Weitere Anmeldemöglichkeiten')
    click('Passkey verloren?')
  }
  fireEvent.change(screen.getByTestId(recover ? 'passkey-recovery-email' : 'registrierung-email'), {
    target: { value: 'test@example.test' },
  })
  return { send, check, addPasskey, onDone }
}
const click = (text: string) => fireEvent.click(screen.getByText(text))
async function confirm(recovery = false) {
  click('E-Mail-Code anfordern')
  fireEvent.change(await screen.findByPlaceholderText('00000000'), { target: { value: '0012 3456' } })
  if (!recovery) {
    expect(screen.getByText('Postfach prüfen')).toBeTruthy()
    expect(screen.queryByTestId('registrierung-rechtliches')).toBeNull()
  }
  if (recovery) fireEvent.change(screen.getByPlaceholderText('xxxx-xxxx-…'), { target: { value: 'old-key' } })
  click('Code bestätigen')
}

describe('passkey first', () => {
  it('only offers the ceremony in a secure browser', () => {
    vi.stubGlobal('PublicKeyCredential', vi.fn())
    vi.stubGlobal('isSecureContext', false)
    expect(canEnrolPasskey()).toBe(false)
  })

  it('allows the established password path without losing the address', () => {
    renderEntry()
    expect(screen.queryByTestId('registrierung-passwort')).toBeNull()
    click('Passwort + Authenticator-App')
    expect((screen.getByTestId('registrierung-email') as HTMLInputElement).value).toBe('test@example.test')
    expect(screen.getByTestId('registrierung-passwort')).toBeTruthy()
    click('Stattdessen Passkey einrichten')
    expect(screen.queryByTestId('registrierung-passwort')).toBeNull()
  })

  it.each([false, true])('uses an explicit credential ceremony after confirmation, recovery %s', async (recovery) => {
    const { addPasskey, check, onDone } = renderEntry(recovery)
    await confirm(recovery)
    await screen.findByText('offline-example')
    if (!recovery) {
      expect(screen.getByText('Schlüssel sichern')).toBeTruthy()
      expect(screen.getByTestId('registrierung-rechtliches')).toBeTruthy()
    }
    expect(check).toHaveBeenCalledWith({
      method: 'POST',
      body: {
        email: 'test@example.test',
        requestId: 'test-request',
        code: '00123456',
        recovery,
        ...(recovery ? { recoveryKey: 'old-key' } : {}),
      },
    })
    expect(onDone).not.toHaveBeenCalled()
    addPasskey.mockResolvedValueOnce({ error: {} })
    click('Gesichert – Passkey erstellen')
    await screen.findByText(/Passkey nicht eingerichtet/)
    expect(screen.getByText(/Neustart verwirft/)).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
    click('Gesichert – Passkey erstellen')
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
    expect(addPasskey).toHaveBeenCalledWith({ context: 'one-use', createSession: true })
  })

  it('offers file and clipboard explicitly, with a manual fallback', async () => {
    const copy = vi.spyOn(clipboard, 'copyToClipboard').mockResolvedValueOnce(false).mockResolvedValue(true)
    const download = vi.spyOn(downloads, 'triggerBrowserDownload').mockImplementationOnce(() => { throw Error('unavailable') }).mockImplementation(() => {})
    renderEntry()
    await confirm()
    await screen.findByText('offline-example')
    expect(copy).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    click('Kopieren')
    await screen.findByText(/manuell sichern/)
    click('Kopieren')
    await screen.findByText(/Zwischenablage/)
    expect(copy).toHaveBeenCalledWith('offline-example')
    click('Als Datei')
    await screen.findByText(/manuell sichern/)
    click('Als Datei')
    expect(download).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/^SteuerEule-Recovery-\d{4}-.*\.txt$/))
  })

  it('can restart from an existing address without signing in', async () => {
    const { check, onDone } = renderEntry()
    check.mockResolvedValue({ error: { status: 409, code: 'ENROL_EXISTS' } })
    await confirm()
    await screen.findByText(/Für diese E-Mail gibt es schon/)
    click('E-Mail ändern / neuer Code')
    expect(screen.getByTestId('registrierung-email')).toBeTruthy()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('explains throttling and rejected codes', async () => {
    const { send, check } = renderEntry()
    send.mockResolvedValueOnce({ error: { status: 429 } })
    click('E-Mail-Code anfordern')
    await screen.findByText(/Zu viele Versuche/)
    check.mockResolvedValue({ error: { status: 400 } })
    await confirm()
    await screen.findByText(/Prüfe deine Angaben/)
  })
})
