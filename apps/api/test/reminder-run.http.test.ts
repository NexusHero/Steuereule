// ADR-0118 §7, §8 over real HTTP: the scheduled run exists only when configured and only for the scheduler's token;
// the one-click unsubscribe turns one kind off with the token from the e-mail, without a sign-in, and only on POST.
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { filingDeadlineFor } from '@steuereule/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMAIL_SENDER, type EmailSender } from '../src/auth/email-sender.js'
import { REMINDER_REPOSITORY } from '../src/reminders/reminder.repository.js'
import { ReminderRunService, UNSUBSCRIBE_TOKENS } from '../src/reminders/reminder-run.service.js'
import type { UnsubscribeTokens } from '../src/reminders/unsubscribe-token.js'
import type { FakeReminderRepository } from './fakes/fake-reminder.repository.js'
import { buildTestApp } from './support/build-test-app.js'

let app: NestFastifyApplication | undefined

afterEach(async () => {
  await app?.close()
  app = undefined
  delete process.env.REMINDER_SCHEDULER_SERVICE_ACCOUNT
})

describe('POST /internal/reminders/run', () => {
  it('does not exist without the scheduler configuration', async () => {
    app = (await buildTestApp()).app
    expect((await app.inject({ method: 'POST', url: '/internal/reminders/run' })).statusCode).toBe(404)
  })

  it('refuses a call without the scheduler’s token', async () => {
    process.env.REMINDER_SCHEDULER_SERVICE_ACCOUNT = 'reminders@project.iam.gserviceaccount.com'
    app = (await buildTestApp()).app
    expect((await app.inject({ method: 'POST', url: '/internal/reminders/run' })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/internal/reminders/run', headers: { authorization: 'Bearer not.a.token' } })).statusCode).toBe(401)
    expect((await app.inject({ method: 'POST', url: '/internal/reminders/run', headers: { cookie: 'better-auth.session_token=tok' } })).statusCode).toBe(401)
  })
})

describe('the run as the app wires it', () => {
  it('sends a due reminder through the e-mail sender, with the unsubscribe headers’ URL on this API', async () => {
    app = (await buildTestApp()).app
    const reminders: FakeReminderRepository = app.get(REMINDER_REPOSITORY)
    reminders.accounts.set('user-run', { email: 'run@beispiel.de', emailVerified: true, assessments: [], taxYears: [{ taxYear: 2025, status: 'pruefung' }] })
    await reminders.grant('user-run', 'filing-deadline', 'email', new Date('2026-01-01T00:00:00Z'))
    const sendReminder = vi.spyOn(app.get<EmailSender>(EMAIL_SENDER), 'sendReminder').mockResolvedValue()

    const result = await app.get(ReminderRunService).run(new Date(`${filingDeadlineFor(2025)}T10:00:00Z`))

    expect(result).toMatchObject({ sent: 1, failed: 0 })
    const [email] = sendReminder.mock.calls[0]!
    expect(email.to).toBe('run@beispiel.de')
    expect(email.subject).toBe('Abgabefrist für deine Steuererklärung 2025 endet heute')
    expect(email.listUnsubscribe).toMatch(/\/v1\/erinnerungen\/abmelden\?token=/)
    expect(email.text).toMatch(/\/erinnerungen\/abmelden\?token=/)
  })
})

describe('POST /v1/erinnerungen/abmelden', () => {
  const target = { userId: 'user-unsub', kind: 'filing-deadline', channel: 'email' } as const

  async function setup() {
    app = (await buildTestApp()).app
    const reminders: FakeReminderRepository = app.get(REMINDER_REPOSITORY)
    const tokens: UnsubscribeTokens = app.get(UNSUBSCRIBE_TOKENS)
    await reminders.grant(target.userId, 'filing-deadline', 'email', new Date('2026-11-01T00:00:00Z'))
    await reminders.grant(target.userId, 'objection-deadline', 'email', new Date('2026-11-01T00:00:00Z'))
    return { reminders, token: encodeURIComponent(tokens.sign(target)) }
  }

  it('turns off that kind only, without a session, as a mail client posts it (RFC 8058)', async () => {
    const { reminders, token } = await setup()
    const response = await app!.inject({
      method: 'POST',
      url: `/v1/erinnerungen/abmelden?token=${token}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'List-Unsubscribe=One-Click',
    })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual({ kind: 'filing-deadline' })
    const consents = await reminders.listConsents(target.userId)
    expect(consents.find((row) => row.kind === 'filing-deadline')?.revokedAt).toBeInstanceOf(Date)
    expect(consents.find((row) => row.kind === 'objection-deadline')?.revokedAt).toBeNull()
  })

  it('stays off when the link is used twice', async () => {
    const { token } = await setup()
    await app!.inject({ method: 'POST', url: `/v1/erinnerungen/abmelden?token=${token}` })
    expect((await app!.inject({ method: 'POST', url: `/v1/erinnerungen/abmelden?token=${token}` })).statusCode).toBe(200)
  })

  it('does nothing on GET, so a scanner that opens the link unsubscribes no one', async () => {
    const { reminders, token } = await setup()
    expect((await app!.inject({ method: 'GET', url: `/v1/erinnerungen/abmelden?token=${token}` })).statusCode).toBe(404)
    expect((await reminders.listConsents(target.userId)).every((row) => row.revokedAt === null)).toBe(true)
  })

  it('refuses a token it did not sign, and none', async () => {
    const { reminders } = await setup()
    expect((await app!.inject({ method: 'POST', url: '/v1/erinnerungen/abmelden?token=forged.token' })).statusCode).toBe(400)
    expect((await app!.inject({ method: 'POST', url: '/v1/erinnerungen/abmelden' })).statusCode).toBe(400)
    expect((await reminders.listConsents(target.userId)).every((row) => row.revokedAt === null)).toBe(true)
  })
})
