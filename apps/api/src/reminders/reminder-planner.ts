import { dueReminder, filingReminderDeadline, isWageTaxCertificateNoticeDue, NOTICE_OFFSET_DAYS, objectionReminderDeadline, prepaymentReminderDeadlines, wageTaxAllowanceExpiryDeadlines, wageTaxCertificateNoticeDay, type DeadlineReminderKind, type ReminderDeadline } from '@steuereule/core'
import { todayInBerlin } from '../deadlines/deadlines.service.js'
import type { ReminderChannelAdapter, ReminderNotice, ReminderUnsubscribeLinks } from './reminder-channel.js'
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
const APP_PATH: Readonly<Record<DeadlineReminderKind, (taxYear: number) => string>> = {
  'objection-deadline': (taxYear) => `/app/steuerjahr/${taxYear}/bescheid`,
  'filing-deadline': (taxYear) => `/app/steuerjahr/${taxYear}/abgabe`,
  'prepayment-due': (taxYear) => `/app/steuerjahr/${taxYear}/vorauszahlungen`,
  'wage-tax-allowance-expiry': (taxYear) => `/app/steuerjahr/${taxYear}/lstb`,
}

/** An account whose weekly Belegabruf found new or corrected reports, with their years, newest first. */
export interface PrefillNoticeTarget {
  readonly userId: string
  readonly changedYears: readonly number[]
}

export interface PrefillNoticeResult {
  readonly sent: number
  readonly alreadyClaimed: number
  readonly failed: number
}

function deadlinesOf(recipient: ReminderRecipient): ReminderDeadline[] {
  return [
    ...recipient.assessments.map((assessment) => objectionReminderDeadline(assessment)),
    ...recipient.taxYears.map((year) => filingReminderDeadline(year)),
    ...(recipient.prepayment === null ? [] : prepaymentReminderDeadlines(recipient.prepayment)),
    ...wageTaxAllowanceExpiryDeadlines(recipient.wageTaxAllowances),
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
        outcome[await this.send(adapter, key, recipient, due, `${this.options.appUrl}${APP_PATH[due.kind](due.taxYear)}`, now)] += 1
      }
    }
    for (const year of this.certificateYears(recipient, today)) {
      for (const consent of recipient.consents.filter((candidate) => candidate.kind === 'wage-tax-certificate')) {
        const adapter = this.channels.get(consent.channel)
        if (adapter === undefined) continue
        const key: ReminderDeliveryKey = { userId: recipient.userId, kind: 'wage-tax-certificate', taxYear: year, deadlineOn: wageTaxCertificateNoticeDay(year), offsetDays: NOTICE_OFFSET_DAYS, channel: consent.channel }
        outcome[await this.send(adapter, key, recipient, { kind: 'wage-tax-certificate', taxYear: year }, `${this.options.appUrl}/app/steuerjahr/${year}/lstb`, now)] += 1
      }
    }
    return outcome
  }

  /**
   * ADR-0118 amendment 2026-12-04: the years whose wage-tax certificate notice is due today. With an active Belegabruf
   * the notice of new reports tells the person when the report arrives; a year whose certificate is entered needs none.
   * There is no reliable signal that an account has employment income, so the notice goes to accounts with the year
   * begun in the app and not filed.
   */
  private certificateYears(recipient: ReminderRecipient, today: string): number[] {
    if (recipient.belegabrufActive) return []
    return recipient.taxYears
      .filter((year) => filingReminderDeadline(year) !== null && !recipient.lstbYears.includes(year.taxYear) && isWageTaxCertificateNoticeDue(year.taxYear, today))
      .map((year) => year.taxYear)
  }

  /**
   * ADR-0121 rule 11: the notice to each account whose background retrieval found new or corrected reports, on every
   * channel it switched the notice on. One notice per account and day, logged like a reminder (claimed before it is
   * sent), so two racing runs send it once.
   */
  async notifyPrefill(targets: readonly PrefillNoticeTarget[], now: Date): Promise<PrefillNoticeResult> {
    const today = todayInBerlin(now)
    const outcome = { sent: 0, alreadyClaimed: 0, failed: 0 }
    for (const target of targets) {
      const newest = target.changedYears[0]
      if (newest === undefined) continue
      const recipient = await this.repository.findRecipient(target.userId)
      if (recipient === null) continue
      for (const consent of recipient.consents.filter((candidate) => candidate.kind === 'new-tax-office-reports')) {
        const adapter = this.channels.get(consent.channel)
        if (adapter === undefined) continue
        const key: ReminderDeliveryKey = { userId: target.userId, kind: 'new-tax-office-reports', taxYear: newest, deadlineOn: today, offsetDays: NOTICE_OFFSET_DAYS, channel: consent.channel }
        const notice: ReminderNotice = { kind: 'new-tax-office-reports', taxYears: target.changedYears }
        outcome[await this.send(adapter, key, recipient, notice, `${this.options.appUrl}/app/steuerjahr/${newest}/bestaetigung`, now)] += 1
      }
    }
    return outcome
  }

  /** Claims, sends and marks one message; a failed send gives its claim back, so a later run tries again. */
  private async send(adapter: ReminderChannelAdapter, key: ReminderDeliveryKey, recipient: ReminderRecipient, reminder: ReminderNotice, appUrl: string, now: Date): Promise<'sent' | 'alreadyClaimed' | 'failed'> {
    if (!(await this.repository.claimDelivery(key))) return 'alreadyClaimed'
    try {
      await adapter.deliver({ userId: key.userId, to: recipient.email, reminder, appUrl, unsubscribe: this.options.unsubscribe(key) })
    } catch {
      // The address is not logged.
      await this.repository.releaseDelivery(key)
      return 'failed'
    }
    await this.repository.markSent(key, now)
    return 'sent'
  }
}
