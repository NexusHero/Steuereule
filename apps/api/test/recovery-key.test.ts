import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { expect, it, vi } from 'vitest'
import type { EmailSender, VerificationEmail } from '../src/auth/email-sender.js'
import { enrolmentPlugin, passkeyPlugin } from '../src/auth/passkey-enrolment.js'
import { stepUpPlugin } from '../src/auth/step-up.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { MockAuthenticator, cookieNamed, ORIGIN } from './support/passkey-device.js'

async function account() {
  const inbox: VerificationEmail[] = []
  const notify = vi.fn()
  const sender: EmailSender = {
    sendVerificationEmail: async mail => { inbox.push(mail) },
    sendPasswordResetEmail: vi.fn(), sendExistingAccountNotice: notify,
    sendUnverifiedAccountWarning: vi.fn(), sendReminder: vi.fn(),
  }
  const limits = createResettableRateLimitStorage({ redisUrl: '' })
  const auth = betterAuth({
    baseURL: ORIGIN, secret: 'example-test-only-onboarding-secret-2026',
    database: memoryAdapter({ user: [], account: [], session: [], verification: [], passkey: [] }),
    plugins: [enrolmentPlugin(sender, ORIGIN, limits, 'lax'), passkeyPlugin(ORIGIN, sender), stepUpPlugin],
  })
  const device = new MockAuthenticator()
  const send = (path: string, body?: object, cookie = '') => auth.handler(new Request(ORIGIN + '/api/auth/' + path, {
    method: body ? 'POST' : 'GET', headers: { origin: ORIGIN, 'content-type': 'application/json', cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }))
  const email = 'anna@example.test'
  async function confirm(recoveryKey?: string) {
    const form = { email, recovery: Boolean(recoveryKey) }
    const { requestId } = await (await send('enrol/request', form)).json() as { requestId: string }
    return send('enrol/confirm', { ...form, recoveryKey, requestId, code: inbox.at(-1)?.enrolmentCode })
  }
  const start = await confirm()
  const { nonce, recoveryKey } = await start.json() as { nonce: string; recoveryKey: string }
  const enrol = cookieNamed(start.headers.get('set-cookie'), 'steuereule.enrol')
  const options = await send('passkey/generate-register-options?context=' + nonce, undefined, enrol)
  const response = device.registrationResponse(await options.json() as { challenge: string })
  const registration = await send('passkey/verify-registration', { response, createSession: true },
    enrol + '; ' + cookieNamed(options.headers.get('set-cookie'), 'passkey'))
  expect(registration.status).toBe(200)
  const login = await send('passkey/generate-authenticate-options')
  const signed = await send('passkey/verify-authentication', {
    response: device.authenticationResponse(await login.json() as { challenge: string }),
  }, cookieNamed(login.headers.get('set-cookie'), 'passkey'))
  expect(signed.status).toBe(200)
  const cookie = cookieNamed(signed.headers.get('set-cookie'), 'session_token')
  const { user } = await (await send('get-session', undefined, cookie)).json() as { user: { id: string } }
  const change = (step: string, key?: string) => send('enrol/key/' + step, { userId: user.id, key }, cookie)
  return { change, confirm, notify, recoveryKey }
}

it('keeps the previous key until confirmation and issues only one replacement per generation', async () => {
  const { change, confirm, notify, recoveryKey } = await account()
  const status = await change('status')
  expect(status.headers.get('cache-control')).toBe('no-store')
  expect(await status.json()).toMatchObject({ expiresAt: expect.any(String) })
  const prepare = await change('prepare')
  expect(prepare.status).toBe(200)
  const { key } = await prepare.json() as { key: string }
  expect(key).not.toEqual(recoveryKey)
  expect((await confirm(recoveryKey)).status).toBe(200)
  expect(notify).not.toHaveBeenCalled()
  const alternate = await (await change('prepare')).json() as { key: string }
  expect((await change('replace', key)).status).toBe(200)
  expect((await change('replace', alternate.key)).status).toBe(400)
  expect((await confirm(recoveryKey)).status).toBe(400)
  expect((await confirm(key)).status).toBe(200)
  expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'key-renewed', to: 'anna@example.test' }))
})

it('requires a new device confirmation after five minutes', async () => {
  const { change, notify } = await account()
  const { key } = await (await change('prepare')).json() as { key: string }
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(Date.now() + 301000)
    expect((await change('replace', key)).status).toBe(403)
    expect(notify).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})
