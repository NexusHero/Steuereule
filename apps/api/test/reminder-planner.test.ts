// ADR-0118 §2, §3, §8, §9: the planner forms the due reminders from the deadlines the app shows, sends each at most
// once per channel, even when two runs race, and only to an account that switched the kind on.
import { appealDeadline, filingDeadlineFor, type ReminderKind } from '@steuereule/core'
import { describe, expect, it } from 'vitest'
import type { ReminderChannelAdapter, ReminderDispatch } from '../src/reminders/reminder-channel.js'
import { ReminderPlanner } from '../src/reminders/reminder-planner.js'
import { FakeReminderRepository, type FakeAccount } from './fakes/fake-reminder.repository.js'

/** 2026-11-16 12:00 in Berlin. */
const NOW = new Date('2026-11-16T11:00:00Z')
const TODAY = '2026-11-16'

class RecordingChannel implements ReminderChannelAdapter {
  readonly channel = 'email' as const
  readonly sent: ReminderDispatch[] = []
  failNext = 0

  async deliver(dispatch: ReminderDispatch): Promise<void> {
    await Promise.resolve()
    if (this.failNext > 0) {
      this.failNext -= 1
      throw new Error('provider down')
    }
    this.sent.push(dispatch)
  }
}

/** A Bescheid date whose Einspruchsfrist ends `days` after TODAY, found with the app's own function (not every day can be an end). */
function assessmentDateEndingIn(days: number): string {
  const target = new Date(`${TODAY}T00:00:00Z`)
  target.setUTCDate(target.getUTCDate() + days)
  const wanted = target.toISOString().slice(0, 10)
  for (let back = 25; back < 45; back += 1) {
    const candidate = new Date(target)
    candidate.setUTCDate(candidate.getUTCDate() - back)
    const date = candidate.toISOString().slice(0, 10)
    if (appealDeadline(date, TODAY).endsOn === wanted) return date
  }
  throw new Error(`no Bescheid date ends its deadline on ${wanted}`)
}

function setup(accounts: Record<string, Partial<FakeAccount>>) {
  const repository = new FakeReminderRepository()
  for (const [userId, account] of Object.entries(accounts)) {
    repository.accounts.set(userId, { email: `${userId}@beispiel.de`, emailVerified: true, assessments: [], taxYears: [], ...account })
  }
  const channel = new RecordingChannel()
  const planner = new ReminderPlanner(repository, [channel], { appUrl: 'https://app.example', unsubscribe: (key) => ({ pageUrl: `https://app.example/u/${key.userId}/${key.kind}`, oneClickUrl: `https://api.example/u/${key.userId}/${key.kind}` }) })
  return { repository, channel, planner }
}

const consent = (repository: FakeReminderRepository, userId: string, kind: ReminderKind) => repository.grant(userId, kind, 'email', new Date('2026-11-01T00:00:00Z'))

describe('ReminderPlanner.run', () => {
  it('sends nothing without a consent, even with a deadline in its window', async () => {
    const { channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'eingegangen' }] } })
    await planner.run(NOW)
    expect(channel.sent).toEqual([])
  })

  it('sends the 7-day objection reminder to a consenting account, with the app link and the unsubscribe link', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'geprüft' }] } })
    await consent(repository, 'a', 'objection-deadline')
    const result = await planner.run(NOW)
    expect(channel.sent).toEqual([
      {
        userId: 'a',
        to: 'a@beispiel.de',
        reminder: { kind: 'objection-deadline', taxYear: 2025, endsOn: '2026-11-23', offsetDays: 7, remainingDays: 7 },
        appUrl: 'https://app.example/app/steuerjahr/2025/bescheid',
        unsubscribe: { pageUrl: 'https://app.example/u/a/objection-deadline', oneClickUrl: 'https://api.example/u/a/objection-deadline' },
      },
    ])
    expect(result).toMatchObject({ sent: 1, failed: 0 })
  })

  it('does not send a kind the account did not switch on', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'eingegangen' }] } })
    await consent(repository, 'a', 'filing-deadline')
    await planner.run(NOW)
    expect(channel.sent).toEqual([])
  })

  it('stops after a revocation', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(3), status: 'eingegangen' }] } })
    await consent(repository, 'a', 'objection-deadline')
    await repository.revoke('a', 'objection-deadline', 'email', NOW)
    await planner.run(NOW)
    expect(channel.sent).toEqual([])
  })

  it('sends nothing to an address that is not verified', async () => {
    const { repository, channel, planner } = setup({ a: { emailVerified: false, assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'eingegangen' }] } })
    await consent(repository, 'a', 'objection-deadline')
    await planner.run(NOW)
    expect(channel.sent).toEqual([])
  })

  it('sends no objection reminder once the objection is lodged', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'einspruch-eingelegt' }] } })
    await consent(repository, 'a', 'objection-deadline')
    await planner.run(NOW)
    expect(channel.sent).toEqual([])
  })

  it('reminds of the filing deadline of a year begun and not filed, linking to its submission', async () => {
    const deadline = filingDeadlineFor(2025)
    const now = new Date(`${deadline}T10:00:00Z`)
    const { repository, channel, planner } = setup({
      a: { taxYears: [{ taxYear: 2025, status: 'entwurf' }, { taxYear: 2024, status: 'eingereicht' }] },
    })
    await consent(repository, 'a', 'filing-deadline')
    await planner.run(now)
    expect(channel.sent.map((dispatch) => [dispatch.reminder, dispatch.appUrl])).toEqual([
      [{ kind: 'filing-deadline', taxYear: 2025, endsOn: deadline, offsetDays: 1, remainingDays: 0 }, 'https://app.example/app/steuerjahr/2025/abgabe'],
    ])
  })

  it('sends a reminder once: a second run of the day sends nothing', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(3), status: 'eingegangen' }] } })
    await consent(repository, 'a', 'objection-deadline')
    await planner.run(NOW)
    const second = await planner.run(new Date(NOW.getTime() + 60 * 60 * 1000))
    expect(channel.sent).toHaveLength(1)
    expect(second).toMatchObject({ sent: 0, alreadyClaimed: 1 })
  })

  it('sends a reminder once when two runs race (two instances)', async () => {
    const { repository, channel, planner } = setup({
      a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'eingegangen' }] },
      b: { assessments: [{ taxYear: 2024, assessmentDate: assessmentDateEndingIn(3), status: 'eingegangen' }] },
    })
    await consent(repository, 'a', 'objection-deadline')
    await consent(repository, 'b', 'objection-deadline')
    const other = new ReminderPlanner(repository, [channel], { appUrl: 'https://app.example', unsubscribe: () => ({ pageUrl: 'p', oneClickUrl: 'o' }) })
    await Promise.all([planner.run(NOW), other.run(NOW)])
    expect(channel.sent.map((dispatch) => dispatch.to).sort()).toEqual(['a@beispiel.de', 'b@beispiel.de'])
  })

  it('sends the 1-day reminder after the 7-day one, as a reminder of its own', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'eingegangen' }] } })
    await consent(repository, 'a', 'objection-deadline')
    await planner.run(NOW)
    await planner.run(new Date('2026-11-22T11:00:00Z'))
    expect(channel.sent.map((dispatch) => ('offsetDays' in dispatch.reminder ? dispatch.reminder.offsetDays : null))).toEqual([7, 1])
  })

  it('releases a failed send so a later run of the day tries again', async () => {
    const { repository, channel, planner } = setup({ a: { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(7), status: 'eingegangen' }] } })
    await consent(repository, 'a', 'objection-deadline')
    channel.failNext = 1
    const failed = await planner.run(NOW)
    expect(failed).toMatchObject({ sent: 0, failed: 1 })
    expect(repository.deliveries.size).toBe(0)
    await planner.run(NOW)
    expect(channel.sent).toHaveLength(1)
    expect([...repository.deliveries.values()][0]?.sentAt).toEqual(NOW)
  })

  it('pages through every consenting account', async () => {
    const accounts = Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [`user-${index}`, { assessments: [{ taxYear: 2025, assessmentDate: assessmentDateEndingIn(3), status: 'eingegangen' }] }]),
    )
    const { repository, channel } = setup(accounts)
    for (const userId of Object.keys(accounts)) await consent(repository, userId, 'objection-deadline')
    const planner = new ReminderPlanner(repository, [channel], { appUrl: 'https://app.example', unsubscribe: () => ({ pageUrl: 'p', oneClickUrl: 'o' }), pageSize: 2 })
    await planner.run(NOW)
    expect(channel.sent).toHaveLength(5)
  })

  it('deletes delivery rows 30 days after their deadline (ADR-0118 §9)', async () => {
    const { repository, planner } = setup({})
    await repository.claimDelivery({ userId: 'a', kind: 'filing-deadline', taxYear: 2024, deadlineOn: '2026-10-16', offsetDays: 1, channel: 'email' })
    await repository.claimDelivery({ userId: 'a', kind: 'filing-deadline', taxYear: 2024, deadlineOn: '2026-10-17', offsetDays: 1, channel: 'email' })
    const result = await planner.run(NOW)
    expect(result.retentionDeleted).toBe(1)
    expect([...repository.deliveries.values()].map((row) => row.key.deadlineOn)).toEqual(['2026-10-17'])
  })
})

describe('ReminderPlanner.notifyPrefill (ADR-0121 rule 11)', () => {
  it('tells an account that switched the notice on which years got new reports, and leads to „Prüfen & bestätigen“', async () => {
    const { repository, channel, planner } = setup({ a: {} })
    await consent(repository, 'a', 'new-tax-office-reports')
    expect(await planner.notifyPrefill([{ userId: 'a', changedYears: [2025, 2024] }], NOW)).toEqual({ sent: 1, alreadyClaimed: 0, failed: 0 })
    expect(channel.sent).toHaveLength(1)
    expect(channel.sent[0]).toMatchObject({ to: 'a@beispiel.de', reminder: { kind: 'new-tax-office-reports', taxYears: [2025, 2024] }, appUrl: 'https://app.example/app/steuerjahr/2025/bestaetigung' })
  })

  it('sends nothing without that consent: a deadline consent is not one, and an unverified address gets nothing', async () => {
    const { repository, channel, planner } = setup({ a: {}, b: { emailVerified: false } })
    await consent(repository, 'a', 'filing-deadline')
    await consent(repository, 'b', 'new-tax-office-reports')
    await planner.notifyPrefill([{ userId: 'a', changedYears: [2025] }, { userId: 'b', changedYears: [2025] }], NOW)
    expect(channel.sent).toEqual([])
  })

  it('sends once a day, even when two runs race, and a failed send is tried again', async () => {
    const { repository, channel, planner } = setup({ a: {} })
    await consent(repository, 'a', 'new-tax-office-reports')
    channel.failNext = 1
    expect((await planner.notifyPrefill([{ userId: 'a', changedYears: [2025] }], NOW)).failed).toBe(1)
    await Promise.all([planner.notifyPrefill([{ userId: 'a', changedYears: [2025] }], NOW), planner.notifyPrefill([{ userId: 'a', changedYears: [2025] }], NOW)])
    expect(channel.sent).toHaveLength(1)
    await planner.notifyPrefill([{ userId: 'a', changedYears: [2025] }], new Date('2026-11-23T11:00:00Z'))
    expect(channel.sent).toHaveLength(2)
  })

  it('the deadline run never sends the notice: it has no deadline', async () => {
    const { repository, channel, planner } = setup({ a: { taxYears: [{ taxYear: 2025, status: 'entwurf' }] } })
    await consent(repository, 'a', 'new-tax-office-reports')
    await planner.run(NOW)
    expect(channel.sent).toEqual([])
  })
})

// ADR-0118 amendment 2026-12-04: the further kinds and the third time of the Abgabefrist, all from the core functions
// the app shows its dates with.
describe('ReminderPlanner.run: the kinds of the amendment', () => {
  const at = (day: string) => new Date(`${day}T10:00:00Z`)

  it('reminds of the Abgabefrist 30, 7 and 1 days ahead, each time once', async () => {
    const { repository, channel, planner } = setup({ a: { taxYears: [{ taxYear: 2026, status: 'entwurf' }] } })
    await consent(repository, 'a', 'filing-deadline')
    const end = filingDeadlineFor(2026)
    const before = (days: number) => {
      const day = new Date(`${end}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() - days)
      return day.toISOString().slice(0, 10)
    }
    for (const days of [31, 30, 29, 8, 7, 3, 1, 0]) await planner.run(at(before(days)))
    expect(channel.sent.map((dispatch) => (dispatch.reminder as { offsetDays: number }).offsetDays)).toEqual([30, 7, 1])
  })

  it('reminds of a prepayment date 7 days ahead only when the notice sets prepayments, and says no amount', async () => {
    const withPrepayments = setup({ a: { prepayment: { taxYear: 2026, setsPrepayments: true } } })
    await consent(withPrepayments.repository, 'a', 'prepayment-due')
    await withPrepayments.planner.run(at('2026-12-03'))
    expect(withPrepayments.channel.sent).toHaveLength(1)
    expect(withPrepayments.channel.sent[0]).toMatchObject({ reminder: { kind: 'prepayment-due', endsOn: '2026-12-10', offsetDays: 7 }, appUrl: 'https://app.example/app/steuerjahr/2026/vorauszahlungen' })
    expect(JSON.stringify(withPrepayments.channel.sent[0])).not.toMatch(/amount|betrag/i)

    const without = setup({ a: { prepayment: { taxYear: 2026, setsPrepayments: false } }, b: {} })
    await consent(without.repository, 'a', 'prepayment-due')
    await consent(without.repository, 'b', 'prepayment-due')
    await without.planner.run(at('2026-12-03'))
    expect(without.channel.sent).toEqual([])
  })

  it('reminds 30 days before the end of an allowance, once per end', async () => {
    const { repository, channel, planner } = setup({ a: { wageTaxAllowances: [{ taxYear: 2026, validThroughYear: 2027 }, { taxYear: 2027, validThroughYear: 2027 }] } })
    await consent(repository, 'a', 'wage-tax-allowance-expiry')
    await planner.run(at('2027-12-01'))
    await planner.run(at('2027-12-01'))
    expect(channel.sent).toHaveLength(1)
    expect(channel.sent[0]).toMatchObject({ reminder: { kind: 'wage-tax-allowance-expiry', endsOn: '2027-12-31', offsetDays: 30 } })
  })

  it('tells on 1 March that the wage-tax certificate is there: not with a Belegabruf, not with the certificate entered, once', async () => {
    const { repository, channel, planner } = setup({
      a: { taxYears: [{ taxYear: 2026, status: 'entwurf' }] },
      b: { taxYears: [{ taxYear: 2026, status: 'entwurf' }], belegabrufActive: true },
      c: { taxYears: [{ taxYear: 2026, status: 'entwurf' }], lstbYears: [2026] },
      d: { taxYears: [{ taxYear: 2026, status: 'abgegeben' }] },
    })
    for (const id of ['a', 'b', 'c', 'd']) await consent(repository, id, 'wage-tax-certificate')
    await planner.run(at('2027-02-28'))
    await planner.run(at('2027-03-01'))
    await planner.run(at('2027-03-02'))
    await planner.run(at('2027-03-09'))
    expect(channel.sent.map((dispatch) => [dispatch.userId, dispatch.reminder])).toEqual([['a', { kind: 'wage-tax-certificate', taxYear: 2026 }]])
  })
})
