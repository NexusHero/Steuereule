import { dueReminder, filingReminderDeadline, objectionReminderDeadline, type ReminderDeadline, type ReminderKind } from '@steuereule/core'
import { todayInBerlin } from '../deadlines/deadlines.service.js'
import type { ReminderChannelAdapter, ReminderUnsubscribeLinks } from './reminder-channel.js'
import type { ReminderDeliveryKey, ReminderRecipient, ReminderRepository } from './reminder.repository.js'

/** ADR-0118 §9: a delivery row outlives its deadline day by this many days. */
export const REMINDER_DELIVERY_RETENTION_DAYS = 30
const PAGE_SIZE = 200

export interface ReminderPlannerOptions {
  /** The web app's origin; the links lead into it. */
  readonly appUrl: string
  readonly unsubscribe: (key: ReminderDeliveryKey) => ReminderUnsubscribeLinks
  readonly pageSize?: number
}

export interface ReminderRunResult {
  readonly recipients: number
  readonly sent: number
  /** Due, but another run (another instance, an earlier hour) holds it already. */
  readonly alreadyClaimed: number
  readonly failed: number
  readonly retentionDeleted: number
}

/** Where a reminder of each kind leads: the Bescheidprüfung, or the submission of the year. */
const APP_PATH: Readonly<Record<ReminderKind, (taxYear: number) => string>> = {
  'objection-deadline': (taxYear) => `/app/steuerjahr/${taxYear}/bescheid`,
  'filing-deadline': (taxYear) => `/app/steuerjahr/${taxYear}/abgabe`,
}

function deadlinesOf(recipient: ReminderRecipient): ReminderDeadline[] {
  return [
    ...recipient.assessments.map((assessment) => objectionReminderDeadline(assessment)),
    ...recipient.taxYears.map((year) => filingReminderDeadline(year)),
  ].filter((deadline): deadline is ReminderDeadline => deadline !== null)
}

function dayBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

/**
 * One run of the reminders (ADR-0118 §3, §8): every account with a standing consent, every deadline of the kinds it
 * switched on, each due reminder claimed in the delivery log before it is sent. The claim is what makes two racing
 * runs send once; a failed send gives its claim back for a later run of the day.
 */
export class ReminderPlanner {
  private readonly channels: ReadonlyMap<string, ReminderChannelAdapter>

  constructor(
    private readonly repository: ReminderRepository,
    channels: readonly ReminderChannelAdapter[],
    private readonly options: ReminderPlannerOptions,
  ) {
    this.channels = new Map(channels.map((adapter) => [adapter.channel, adapter]))
  }

  async run(now: Date): Promise<ReminderRunResult> {
    const today = todayInBerlin(now)
    const pageSize = this.options.pageSize ?? PAGE_SIZE
    let recipients = 0
    let sent = 0
    let alreadyClaimed = 0
    let failed = 0
    let after: string | null = null
    for (;;) {
      const page = await this.repository.listRecipients(after, pageSize)
      if (page.length === 0) break
      for (const recipient of page) {
        recipients += 1
        const outcome = await this.remind(recipient, today, now)
        sent += outcome.sent
        alreadyClaimed += outcome.alreadyClaimed
        failed += outcome.failed
      }
      after = page.at(-1)!.userId
      if (page.length < pageSize) break
    }
    const retentionDeleted = await this.repository.deleteDeliveriesBefore(dayBefore(today, REMINDER_DELIVERY_RETENTION_DAYS))
    return { recipients, sent, alreadyClaimed, failed, retentionDeleted }
  }

  private async remind(recipient: ReminderRecipient, today: string, now: Date): Promise<{ sent: number; alreadyClaimed: number; failed: number }> {
    const outcome = { sent: 0, alreadyClaimed: 0, failed: 0 }
    for (const deadline of deadlinesOf(recipient)) {
      const due = dueReminder(deadline, today)
      if (due === null) continue
      for (const consent of recipient.consents.filter((candidate) => candidate.kind === due.kind)) {
        const adapter = this.channels.get(consent.channel)
        if (adapter === undefined) continue
        const key: ReminderDeliveryKey = { userId: recipient.userId, kind: due.kind, taxYear: due.taxYear, deadlineOn: due.endsOn, offsetDays: due.offsetDays, channel: consent.channel }
        if (!(await this.repository.claimDelivery(key))) {
          outcome.alreadyClaimed += 1
          continue
        }
        try {
          await adapter.deliver({ to: recipient.email, reminder: due, appUrl: `${this.options.appUrl}${APP_PATH[due.kind](due.taxYear)}`, unsubscribe: this.options.unsubscribe(key) })
        } catch {
          // The claim goes back, so the next run of the day tries again; the address is not logged.
          await this.repository.releaseDelivery(key)
          outcome.failed += 1
          continue
        }
        await this.repository.markSent(key, now)
        outcome.sent += 1
      }
    }
    return outcome
  }
}
