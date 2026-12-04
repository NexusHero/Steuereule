// ADR-0118 §5 contract: a reminder names the kind, the tax year, the deadline day and the days left, and links into
// the app and to the unsubscribe. It carries no amount, no tax ID or tax number, no name and nothing else.
import { DEADLINE_REMINDER_KINDS, REMINDER_OFFSETS_DAYS, type DueReminder } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import type { ReminderDispatch } from '../src/reminders/reminder-channel.js'
import { renderReminderEmail } from '../src/reminders/reminder-message.js'

const dispatch = (reminder: DueReminder): ReminderDispatch => ({
  userId: 'user-1',
  to: 'erika.mustermann@beispiel.de',
  reminder,
  appUrl: `https://app.steuereule.example/app/steuerjahr/${reminder.taxYear}/bescheid`,
  unsubscribe: { pageUrl: 'https://app.steuereule.example/erinnerungen/abmelden?token=abc.def', oneClickUrl: 'https://api.steuereule.example/v1/erinnerungen/abmelden?token=abc.def' },
})

const CASES: DueReminder[] = DEADLINE_REMINDER_KINDS.flatMap((kind) =>
  REMINDER_OFFSETS_DAYS.flatMap((offsetDays) =>
    (offsetDays === 7 ? [7, 4, 2] : [1, 0]).map((remainingDays) => ({ kind, taxYear: 2025, endsOn: '2026-11-23', offsetDays, remainingDays })),
  ),
)

/** Every digit the message may carry: the tax year, the deadline day and the days left; links are not message text. */
function digitsBeyondTheAllowed(text: string, reminder: DueReminder): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replaceAll(String(reminder.taxYear), '')
    .replaceAll('23.11.2026', '')
    .replace(new RegExp(`\\b${reminder.remainingDays}\\b`, 'g'), '')
    .replace(/[^0-9]/g, '')
}

describe('renderReminderEmail', () => {
  it.each(CASES)('$kind, $remainingDays days left: no figure beyond the year, the day and the days left', (reminder) => {
    const { subject, text, html } = renderReminderEmail(dispatch(reminder))
    for (const part of [subject, text, html.replace(/<[^>]+>/g, ' ')]) {
      expect(digitsBeyondTheAllowed(part, reminder)).toBe('')
      expect(part).not.toMatch(/€|EUR|Euro/i)
      expect(part).not.toContain('erika')
      expect(part).not.toContain('Mustermann')
    }
  })

  it('says what is due, when, and leads into the app', () => {
    const objection = renderReminderEmail(dispatch({ kind: 'objection-deadline', taxYear: 2025, endsOn: '2026-11-23', offsetDays: 7, remainingDays: 7 }))
    expect(objection.subject).toBe('Einspruchsfrist für deinen Steuerbescheid 2025 endet in 7 Tagen')
    expect(objection.text).toContain('am 23.11.2026')
    expect(objection.text).toContain('https://app.steuereule.example/app/steuerjahr/2025/bescheid')
    expect(objection.html).toContain('href="https://app.steuereule.example/app/steuerjahr/2025/bescheid"')

    const filing = renderReminderEmail(dispatch({ kind: 'filing-deadline', taxYear: 2025, endsOn: '2026-11-23', offsetDays: 1, remainingDays: 1 }))
    expect(filing.subject).toBe('Abgabefrist für deine Steuererklärung 2025 endet morgen')
    expect(filing.text).toContain('Falls du zur Abgabe verpflichtet bist')
  })

  it('says “heute” on the day itself', () => {
    expect(renderReminderEmail(dispatch({ kind: 'objection-deadline', taxYear: 2025, endsOn: '2026-11-23', offsetDays: 1, remainingDays: 0 })).subject).toBe(
      'Einspruchsfrist für deinen Steuerbescheid 2025 endet heute',
    )
  })

  it('carries the unsubscribe page in the body and the one-click URL for the headers (RFC 8058)', () => {
    const email = renderReminderEmail(dispatch(CASES[0]!))
    expect(email.text).toContain('https://app.steuereule.example/erinnerungen/abmelden?token=abc.def')
    expect(email.html).toContain('href="https://app.steuereule.example/erinnerungen/abmelden?token=abc.def"')
    expect(email.listUnsubscribe).toBe('https://api.steuereule.example/v1/erinnerungen/abmelden?token=abc.def')
  })

  it('the notice of new reports names the years and nothing of the reports (ADR-0121 rule 11)', () => {
    const email = renderReminderEmail({ ...dispatch(CASES[0]!), reminder: { kind: 'new-tax-office-reports', taxYears: [2025, 2023, 2024] }, appUrl: 'https://app.steuereule.example/app/steuerjahr/2025/bestaetigung' })
    expect(email.subject).toBe('Neue Meldungen vom Finanzamt für 2023, 2024 und 2025')
    expect(email.text).toContain('„Prüfen & bestätigen“')
    for (const part of [email.subject, email.text, email.html.replace(/<[^>]+>/g, ' ')]) {
      expect(part.replace(/https?:\/\/\S+/g, '').replace(/2023|2024|2025/g, '').replace(/[^0-9]/g, '')).toBe('')
      expect(part).not.toMatch(/€|EUR|Euro|GmbH|Lohnsteuer/i)
    }
  })

  it('escapes the links inside the HTML', () => {
    const email = renderReminderEmail({ ...dispatch(CASES[0]!), appUrl: 'https://app.example/x?a=1&b="2"' })
    expect(email.html).toContain('href="https://app.example/x?a=1&amp;b=&quot;2&quot;"')
  })
})
