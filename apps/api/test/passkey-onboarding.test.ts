import { z } from 'zod'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { expect, it, vi } from 'vitest'
import { disconnectAssistants } from '../src/session/oauth-grant-models.js'
import { renderEmail } from '../src/mail/email-content.js'
import type { EmailSender, VerificationEmail } from '../src/mail/email-sender.js'
import { enrolmentPlugin, passkeyPlugin } from '../src/auth/passkey-enrolment.js'
import { createResettableRateLimitStorage } from '../src/auth/rate-limit-storage.js'

it.each(['http://localhost:8081', 'https://app.example.test'])('guides a new user from the verification email to the key backup at %s', async (web) => {
  const inbox: VerificationEmail[] = []
  const sender: EmailSender = {
    sendVerificationEmail: async (email) => { inbox.push(email) },
    sendPasswordResetEmail: vi.fn(),
    sendExistingAccountNotice: vi.fn(),
    sendUnverifiedAccountWarning: vi.fn(),
    sendReminder: vi.fn(),
  }
  const limits = createResettableRateLimitStorage({ redisUrl: '' })
  const users: Record<string, unknown>[] = []
  const auth = betterAuth({
    baseURL: web,
    secret: 'example-test-only-onboarding-secret-2026',
    database: memoryAdapter({ user: users, account: [], session: [], verification: [], passkey: [] }),
    plugins: [enrolmentPlugin(sender, web, limits, 'lax'), passkeyPlugin(web, sender)],
  })
  const post = (step: string, values: object) => auth.handler(new Request(web + '/api/auth/enrol/' + step, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: web },
    body: JSON.stringify(values),
  }))
  const form = { email: ' Clara@Example.test ', recovery: false }
  const sent = await post('request', form)
  expect(sent.status).toBe(200)
  expect(inbox).toHaveLength(1)
  const mail = inbox[0]!
  expect(mail.to).toBe('clara@example.test')
  expect(mail.enrolmentCode).toMatch(/^\d{8}$/)
  const content = renderEmail(mail, 'verification')
  for (const body of [content.text, content.html]) {
    expect(body).toContain('zehn Minuten')
    expect(body.split(mail.enrolmentCode!)).toHaveLength(2)
    expect(body).not.toContain('http')
  }
  const { requestId } = z.object({ requestId: z.string() }).parse(await sent.json())
  const confirmed = await post('confirm', { ...form, requestId, code: mail.enrolmentCode })
  expect(confirmed.status).toBe(200)
  expect(confirmed.headers.get('cache-control')).toBe('no-store')
  expect(await confirmed.json()).toMatchObject({ recoveryKey: expect.stringMatching(/^[a-f0-9]{4}(-[a-f0-9]{4}){7}$/) })
  // The account only exists once the person finishes the device dialog.
  expect(users).toHaveLength(0)
})

it('disconnects every assistant grant for the recovering user only', async () => {
  const deleteMany = vi.fn().mockResolvedValue(1)
  await disconnectAssistants({ deleteMany }, 'owner')
  expect(deleteMany.mock.calls).toEqual(['oauthRefreshToken', 'oauthAccessToken', 'oauthConsent'].map((model) =>
    [{ model, where: [{ field: 'userId', value: 'owner' }] }]))
})

it.each(['status', 'prepare', 'replace'])('requires sign-in for recovery key %s', async (step) => {
  const web = 'https://app.example.test'
  const sender: EmailSender = {
    sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendExistingAccountNotice: vi.fn(),
    sendUnverifiedAccountWarning: vi.fn(), sendReminder: vi.fn(),
  }
  const auth = betterAuth({
    baseURL: web, secret: 'example-test-only-onboarding-secret-2026',
    database: memoryAdapter({ user: [], account: [], session: [], verification: [], passkey: [] }),
    plugins: [enrolmentPlugin(sender, web, createResettableRateLimitStorage({ redisUrl: '' }), 'lax')],
  })
  const response = await auth.handler(new Request(web + '/api/auth/enrol/key/' + step, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: web },
    body: JSON.stringify({ userId: 'example', key: '1234-5678-1234-5678-1234-5678-1234-5678' }),
  }))
  expect(response.status).toBe(401)
})
