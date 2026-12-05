// ADR-0118 §6: the e-mail channel renders the dispatch and hands it to the e-mail seam with the one-click URL.
import { describe, expect, it, vi } from 'vitest'
import type { EmailSender, ReminderEmail } from '../src/auth/email-sender.js'
import { EmailReminderChannel } from '../src/reminders/email-reminder-channel.js'
import type { ReminderDispatch } from '../src/reminders/reminder-channel.js'

const dispatch: ReminderDispatch = {
  userId: 'user-1',
  to: 'nutzer@beispiel.de',
  reminder: { kind: 'filing-deadline', taxYear: 2025, endsOn: '2026-07-31', offsetDays: 7, remainingDays: 7 },
  appUrl: 'https://app.example/app/steuerjahr/2025/abgabe',
  unsubscribe: { pageUrl: 'https://app.example/erinnerungen/abmelden?token=t', oneClickUrl: 'https://api.example/v1/erinnerungen/abmelden?token=t' },
}

function sender(sendReminder: (email: ReminderEmail) => Promise<void>): EmailSender {
  return { sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn(), sendExistingAccountNotice: vi.fn(), sendUnverifiedAccountWarning: vi.fn(), sendReminder }
}

describe('EmailReminderChannel', () => {
  it('is the e-mail channel and sends the rendered reminder to the address', async () => {
    const sent: ReminderEmail[] = []
    const channel = new EmailReminderChannel(sender(async (email) => void sent.push(email)))
    expect(channel.channel).toBe('email')
    await channel.deliver(dispatch)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: 'nutzer@beispiel.de', subject: 'Abgabefrist für deine Steuererklärung 2025 endet in 7 Tagen', listUnsubscribe: dispatch.unsubscribe.oneClickUrl })
    expect(sent[0]!.text).toContain(dispatch.appUrl)
  })

  it('lets a failed send fail, so the planner releases the claim', async () => {
    const channel = new EmailReminderChannel(sender(() => Promise.reject(new Error('provider down'))))
    await expect(channel.deliver(dispatch)).rejects.toThrow('provider down')
  })
})
