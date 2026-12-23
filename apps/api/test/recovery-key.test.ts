import type { PrismaClient } from '@prisma/client'
import { buildOptions } from '../src/auth/better-auth.js'
import { testUtils } from 'better-auth/plugins'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { expect, it, vi } from 'vitest'
import type { EmailSender, VerificationEmail } from '../src/mail/email-sender.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'
import { MockAuthenticator, cookieNamed, ORIGIN } from './support/passkey-device.js'

async function account(provider?: string, beforeLogin?: () => void) {
  const inbox: VerificationEmail[] = []
  const notify = vi.fn()
  const sender: EmailSender = {
    sendVerificationEmail: async mail => { inbox.push(mail) },
    sendPasswordResetEmail: vi.fn(), sendExistingAccountNotice: notify,
    sendUnverifiedAccountWarning: vi.fn(), sendReminder: vi.fn(),
  }
  const limits = createResettableRateLimitStorage({ redisUrl: '' })
  const authOptions = buildOptions({
    baseUrl: ORIGIN, webAppUrl: ORIGIN, prisma: {} as PrismaClient, trustedOrigins: [],
    rateLimitStorage: limits, emailSender: sender, secret: 'example-test-only-onboarding-secret-2026',
    databaseAdapter: memoryAdapter({ user: [], account: [], session: [], verification: [], passkey: [], jwks: [], oauthAccessToken: [], oauthRefreshToken: [], oauthConsent: [] }),
  })
  const auth = betterAuth({ ...authOptions, plugins: [...(authOptions.plugins ?? []), testUtils()] })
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
  let recoveryKey = ''
  if (provider) {
    const { test, internalAdapter } = await auth.$context
    const user = await test.saveUser(test.createUser({ email, emailVerified: true }))
    await internalAdapter.linkAccount({ providerId: provider, userId: user.id, accountId: provider + '-fixture', createdAt: new Date(), updatedAt: new Date() })
    const { headers } = await test.login({ userId: user.id })
    const signedIn = headers.get('cookie')!
    const options = await send('passkey/generate-register-options', undefined, signedIn)
    const response = device.registrationResponse(await options.json() as { challenge: string })
    const result = await send('passkey/verify-registration', { response }, signedIn + '; ' + cookieNamed(options.headers.get('set-cookie'), 'passkey'))
    expect(result.status).toBe(200)
  } else {
    const start = await confirm()
    const { nonce, recoveryKey: saved } = await start.json() as { nonce: string; recoveryKey: string }
    recoveryKey = saved
    const enrol = cookieNamed(start.headers.get('set-cookie'), 'steuereule.enrol')
    const options = await send('passkey/generate-register-options?context=' + nonce, undefined, enrol)
    const response = device.registrationResponse(await options.json() as { challenge: string })
    const registration = await send('passkey/verify-registration', { response, createSession: true },
      enrol + '; ' + cookieNamed(options.headers.get('set-cookie'), 'passkey'))
    expect(registration.status).toBe(200)
  }
  beforeLogin?.()
  const login = await send('passkey/generate-authenticate-options')
  const signed = await send('passkey/verify-authentication', {
    response: device.authenticationResponse(await login.json() as { challenge: string }),
  }, cookieNamed(login.headers.get('set-cookie'), 'passkey'))
  expect(signed.status).toBe(200)
  const cookie = cookieNamed(signed.headers.get('set-cookie'), 'session_token')
  const { user } = await (await send('get-session', undefined, cookie)).json() as { user: { id: string } }
  const change = (step: string, key?: string) => send('enrol/key/' + step, { userId: user.id, key }, cookie)
  const reissue = (step: string, values: object = {}) => send('enrol/key/' + step, { userId: user.id, expired: true, ...values }, cookie)
  const migrate = (step: string, values: object = {}) => send('enrol/key/' + step, { userId: user.id, migrate: true, ...values }, cookie)
  async function removeOnlyPasskey() {
    const list = await send('passkey/list-user-passkeys', undefined, cookie)
    const keys = await list.json() as { id: string }[]
    expect(keys).toHaveLength(1)
    return send('passkey/delete-passkey', { id: keys[0]!.id }, cookie)
  }
  return { change, confirm, notify, recoveryKey, migrate, inbox, removeOnlyPasskey, reissue }
}

it('keeps the previous key until confirmation and issues only one replacement per generation', async () => {
  const { change, confirm, notify, recoveryKey } = await account()
  const status = await change('status')
  expect(status.headers.get('cache-control')).toBe('no-store')
  expect(await status.json()).toMatchObject({ expiresAt: expect.any(String) })
  const prepare = await change('prepare')
  expect(prepare.status).toBe(200)
  const { key, revision, validUntil } = await prepare.json() as { key: string; revision: string; validUntil: string }
  expect(revision).toBeTruthy()
  expect(Date.parse(validUntil)).toBeGreaterThan(Date.now())
  expect(Date.parse(validUntil)).toBeLessThanOrEqual(Date.now() + 300000)
  expect(key).not.toEqual(recoveryKey)
  expect((await confirm(recoveryKey)).status).toBe(200)
  expect(notify).not.toHaveBeenCalled()
  const alternate = await (await change('prepare')).json() as { key: string }
  expect((await change('replace', key)).status).toBe(200)
  expect(await (await change('status')).json()).toMatchObject({ revision })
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

it.each(['apple', 'google'])('keeps %s until the owner confirms the mailbox and saves a replacement method', async provider => {
  const { change, migrate, inbox, confirm, removeOnlyPasskey, notify } = await account(provider)
  const before = await change('status')
  expect(await before.json()).toMatchObject({ providerRetired: false })
  const proposal = await migrate('prepare')
  expect(proposal.status).toBe(200)
  const { key } = await proposal.json() as { key: string }
  const code = inbox.at(-1)?.enrolmentCode
  expect(code).toMatch(/^\d{8}$/)
  expect((await migrate('replace', { key })).status).toBe(400)
  expect(await (await change('status')).json()).toMatchObject({ providerRetired: false })
  expect((await migrate('replace', { key, code })).status).toBe(200)
  expect(notify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'provider-retired' }))
  const removal = await removeOnlyPasskey()
  expect(removal.status).toBe(400)
  expect(await removal.json()).toMatchObject({ code: 'LAST_PASSKEY' })
  expect(await (await change('status')).json()).toMatchObject({ providerRetired: true, expiresAt: expect.any(String) })
  expect((await confirm(key)).status).toBe(200)
})

it('reissues an expired key only with a fresh passkey sign-in and mailbox confirmation', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const { reissue, inbox, confirm, recoveryKey } = await account(undefined, () => {
      vi.setSystemTime(Date.now() + 11 * 365 * 86400000)
    })
    expect((await confirm(recoveryKey)).status).toBe(400)
    const result = await reissue('prepare')
    expect(result.status).toBe(200)
    const { key } = await result.json() as { key: string }
    const code = inbox.at(-1)?.enrolmentCode
    expect((await reissue('replace', { key })).status).toBe(400)
    expect((await reissue('replace', { key, code })).status).toBe(200)
    expect((await confirm(key)).status).toBe(200)
    expect((await reissue('prepare')).status).toBe(400)
  } finally { vi.useRealTimers() }
})
