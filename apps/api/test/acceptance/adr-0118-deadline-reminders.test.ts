// ADR-0118 — deadline reminders against the real server and real Postgres: the consent over HTTP, the run under the
// `reminders` system reason through the row-level policies, one e-mail per reminder even when two runs race on the
// unique index, and the one-click unsubscribe without a session.
import { filingDeadlineFor } from '@steuereule/core'
import { describe, expect, it, vi } from 'vitest'
import { EMAIL_SENDER, type EmailSender } from '../../src/auth/email-sender.js'
import { ReminderRunService } from '../../src/reminders/reminder-run.service.js'
import { app, baseUrl, prisma, signUp, useAcceptanceServer } from '../support/acceptance-server.js'

const ALLOWED_ORIGIN = 'https://allowed.example.com'

describe('ADR-0118 — deadline reminders, against the real server', () => {
  useAcceptanceServer({
    env: {
      GUEST_SESSION_SECRET: 'adr-0118-secret',
      BETTER_AUTH_SECRET: 'adr-0118-better-auth-secret-0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:39973',
      CORS_ALLOWED_ORIGINS: ALLOWED_ORIGIN,
    },
    cleanup: async () => {
      await prisma.reminderDelivery.deleteMany()
      await prisma.reminderConsent.deleteMany()
      await prisma.taxYear.deleteMany()
      await prisma.$executeRawUnsafe(`DELETE FROM "TaxDataAccessLog"`)
      await prisma.twoFactor.deleteMany()
      await prisma.session.deleteMany()
      await prisma.account.deleteMany()
      await prisma.verification.deleteMany()
      await prisma.user.deleteMany()
    },
  })

  const switchOn = (cookie: string) =>
    fetch(`${baseUrl}/v1/erinnerungen/filing-deadline/email`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: ALLOWED_ORIGIN, cookie },
      body: JSON.stringify({ enabled: true }),
    })

  it('sends the filing reminder of a year begun once, even when two runs race, and stops after the unsubscribe', async () => {
    const { cookie, userId } = await signUp('erinnerung@example.com')
    await prisma.taxYear.create({ data: { userId, taxYear: 2025, baseEstimate: 0, openItems: 0, status: 'entwurf' } })
    expect((await switchOn(cookie)).status).toBe(200)

    const sendReminder = vi.spyOn(app.get<EmailSender>(EMAIL_SENDER, { strict: false }), 'sendReminder').mockResolvedValue()
    const run = app.get(ReminderRunService, { strict: false })
    const onTheDay = new Date(`${filingDeadlineFor(2025)}T10:00:00Z`)
    const [first, second] = await Promise.all([run.run(onTheDay), run.run(onTheDay)])

    expect(first.sent + second.sent).toBe(1)
    expect(sendReminder).toHaveBeenCalledOnce()
    const [email] = sendReminder.mock.calls[0]!
    expect(email.to).toBe('erinnerung@example.com')
    expect(email.subject).toBe('Abgabefrist für deine Steuererklärung 2025 endet heute')
    const rows = await prisma.reminderDelivery.findMany({ where: { userId } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'filing-deadline', taxYear: 2025, deadlineOn: filingDeadlineFor(2025), offsetDays: 1, channel: 'email' })
    expect(rows[0]!.sentAt).toBeInstanceOf(Date)

    // The one-click URL from the headers, posted as a mail client does (RFC 8058), without a session.
    const unsubscribed = await fetch(email.listUnsubscribe.replace(/^https?:\/\/[^/]+/, baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    })
    expect(unsubscribed.status).toBe(200)
    const settings = await fetch(`${baseUrl}/v1/erinnerungen`, { headers: { origin: ALLOWED_ORIGIN, cookie } })
    expect(((await settings.json()) as { settings: { kind: string; enabled: boolean }[] }).settings.find((row) => row.kind === 'filing-deadline')?.enabled).toBe(false)

    await prisma.reminderDelivery.deleteMany()
    sendReminder.mockClear()
    await run.run(onTheDay)
    expect(sendReminder).not.toHaveBeenCalled()
  })

  it('reminds no year that was filed, and no account that did not switch the kind on', async () => {
    const filed = await signUp('abgegeben@example.com')
    await prisma.taxYear.create({ data: { userId: filed.userId, taxYear: 2025, baseEstimate: 0, openItems: 0, status: 'eingereicht' } })
    expect((await switchOn(filed.cookie)).status).toBe(200)
    const silent = await signUp('ohne-einwilligung@example.com')
    await prisma.taxYear.create({ data: { userId: silent.userId, taxYear: 2025, baseEstimate: 0, openItems: 0, status: 'entwurf' } })

    const sendReminder = vi.spyOn(app.get<EmailSender>(EMAIL_SENDER, { strict: false }), 'sendReminder').mockResolvedValue()
    await app.get(ReminderRunService, { strict: false }).run(new Date(`${filingDeadlineFor(2025)}T10:00:00Z`))
    expect(sendReminder).not.toHaveBeenCalled()
  })
})
