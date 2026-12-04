import { appealDeadline } from './assessment'
import { prepaymentDueDates } from './prepayment-adjustment'
import { dayNumber, filingDeadlineFor, isSupportedDeadlineYear } from './deadlines'
import { isTaxYearStatus, type TaxYearStatus } from './tax-year-status'

/**
 * The kinds of reminder about a deadline (ADR-0118 §1, amendment 2026-12-04), each with its source function below:
 * the Einspruchsfrist, the Abgabefrist, a prepayment date (§ 37 Abs. 3 EStG) and the end of a wage-tax allowance
 * (§ 39a EStG).
 */
export type DeadlineReminderKind = 'objection-deadline' | 'filing-deadline' | 'prepayment-due' | 'wage-tax-allowance-expiry'
export const DEADLINE_REMINDER_KINDS: readonly DeadlineReminderKind[] = ['objection-deadline', 'filing-deadline', 'prepayment-due', 'wage-tax-allowance-expiry']

/**
 * The kinds of reminder that have no deadline: the weekly Belegabruf found new or corrected reports (ADR-0121 rule 11),
 * and the wage-tax certificate is due from the employer (1 March after the tax year). Both are sent by their own
 * trigger, not by the deadline planner.
 */
export type NoticeReminderKind = 'new-tax-office-reports' | 'wage-tax-certificate'
export const NOTICE_REMINDER_KINDS: readonly NoticeReminderKind[] = ['new-tax-office-reports', 'wage-tax-certificate']

/** The kinds of reminder (ADR-0118 §1): a closed set, extended by a new value. */
export type ReminderKind = DeadlineReminderKind | NoticeReminderKind
export const REMINDER_KINDS: readonly ReminderKind[] = [...DEADLINE_REMINDER_KINDS, ...NOTICE_REMINDER_KINDS]

/**
 * The channels a reminder goes out on (ADR-0118 §6, amendment 2026-12-04): e-mail, `push` (the native apps through
 * APNs and FCM, ADR-0122 rule 11) and `web-push` (a browser's service worker, VAPID). Each has its own consent rows.
 */
export type ReminderChannel = 'email' | 'push' | 'web-push'
export const REMINDER_CHANNELS: readonly ReminderChannel[] = ['email', 'push', 'web-push']

/** Days before the deadline a reminder is sent (ADR-0118 §1, amendment 2026-12-04): fixed per kind, never a setting. */
export type ReminderOffset = 30 | 7 | 1
export const REMINDER_OFFSETS_DAYS: readonly ReminderOffset[] = [30, 7, 1]

/**
 * The times of each kind. The Einspruchsfrist is short and counted from the Bescheid: 7 and 1 days. The Abgabefrist is
 * long: 30, 7 and 1. A prepayment date asks for a payment: 7 days ahead, once. An allowance that ends needs an
 * application for a new one: 30 days ahead, once.
 */
export const REMINDER_OFFSETS_BY_KIND: Readonly<Record<DeadlineReminderKind, readonly ReminderOffset[]>> = {
  'objection-deadline': [7, 1],
  'filing-deadline': [30, 7, 1],
  'prepayment-due': [7],
  'wage-tax-allowance-expiry': [30],
}

/** The offset a notice without a deadline is logged under in the delivery log: one per account, kind and day. */
export const NOTICE_OFFSET_DAYS = 0

/** @pure-helper — reads a stored kind back: a value outside the set is no kind, not a guess. */
export function isReminderKind(value: string): value is ReminderKind {
  return (REMINDER_KINDS as readonly string[]).includes(value)
}

/** @pure-helper — reads a stored channel back. */
export function isReminderChannel(value: string): value is ReminderChannel {
  return (REMINDER_CHANNELS as readonly string[]).includes(value)
}

/** A deadline a reminder can be about. */
export interface ReminderDeadline {
  readonly kind: DeadlineReminderKind
  readonly taxYear: number
  /** The last day, ISO yyyy-mm-dd. */
  readonly endsOn: string
}

/** A reminder due on a day: its deadline, which of its times it is and the whole days left. */
export interface DueReminder extends ReminderDeadline {
  readonly offsetDays: ReminderOffset
  readonly remainingDays: number
}

/**
 * @pure-helper — the window of each time (ADR-0118 §3): the time of `offsets` that is the nearest one not yet passed.
 * With 7 and 1 the 7-day reminder goes while more than one and at most seven days are left, the 1-day one on the day
 * before and on the day. A missed run or a late consent still sends the reminder of the window it falls in.
 */
export function dueReminderOffset(remainingDays: number, offsets: readonly ReminderOffset[] = [7, 1]): ReminderOffset | null {
  if (remainingDays < 0) return null
  const candidates = offsets.filter((offset) => offset >= remainingDays)
  return candidates.length === 0 ? null : (Math.min(...candidates) as ReminderOffset)
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * The Einspruchsfrist a reminder is about (§ 355 Abs. 1 AO): the end `appealDeadline` computes for the Bescheid,
 * the very day the Bescheidprüfung shows. Only while the objection can still be lodged: a Bescheid without a date
 * has no deadline, one with a lodged objection needs no reminder.
 */
export function objectionReminderDeadline(assessment: { readonly taxYear: number; readonly assessmentDate: string | null; readonly status: string }): ReminderDeadline | null {
  if (assessment.assessmentDate === null || !ISO_DAY.test(assessment.assessmentDate)) return null
  if (assessment.status !== 'eingegangen' && assessment.status !== 'geprüft') return null
  return { kind: 'objection-deadline', taxYear: assessment.taxYear, endsOn: appealDeadline(assessment.assessmentDate, assessment.assessmentDate).endsOn }
}

const NOT_FILED: readonly TaxYearStatus[] = ['entwurf', 'pruefung']

/**
 * The Abgabefrist a reminder is about (§ 149 Abs. 2 AO, `filingDeadlineFor`), for a year begun in the app and not
 * filed (ADR-0039 states `entwurf`, `pruefung`). Whether filing is mandatory the app does not know; the message says so.
 */
export function filingReminderDeadline(year: { readonly taxYear: number; readonly status: string }): ReminderDeadline | null {
  if (!isTaxYearStatus(year.status) || !NOT_FILED.includes(year.status)) return null
  if (!isSupportedDeadlineYear(year.taxYear)) return null
  return { kind: 'filing-deadline', taxYear: year.taxYear, endsOn: filingDeadlineFor(year.taxYear) }
}

/** @pure-helper — the reminder due for `deadline` on `today` (ISO, Europe/Berlin), or null. */
export function dueReminder(deadline: ReminderDeadline, today: string): DueReminder | null {
  const remainingDays = dayNumber(deadline.endsOn) - dayNumber(today)
  const offsetDays = dueReminderOffset(remainingDays, REMINDER_OFFSETS_BY_KIND[deadline.kind])
  return offsetDays === null ? null : { ...deadline, offsetDays, remainingDays }
}

/**
 * The prepayment dates of the year a Vorauszahlungsbescheid is on (§ 37 Abs. 3 EStG): 10 March, 10 June, 10 September,
 * 10 December, the very dates `prepaymentDueDates` gives the Vorauszahlungen screen. Only when the notice sets
 * prepayments at all (a notice of zero prepayments asks for no payment).
 */
export function prepaymentReminderDeadlines(notice: { readonly taxYear: number; readonly setsPrepayments: boolean }): ReminderDeadline[] {
  if (!notice.setsPrepayments) return []
  return prepaymentDueDates(notice.taxYear).map((endsOn) => ({ kind: 'prepayment-due', taxYear: notice.taxYear, endsOn }))
}

/** The last day an allowance entered as a Lohnsteuerabzugsmerkmal counts: the end of its last year (§ 39a Abs. 1 Satz 2 EStG). */
export function wageTaxAllowanceValidUntil(validThroughYear: number): string {
  return `${validThroughYear}-12-31`
}

/**
 * The end of the allowances an account recorded (#650, § 39a EStG), one reminder per end: a record of each year of a two-year
 * validity names the same end, and the latest record stands for it.
 */
export function wageTaxAllowanceExpiryDeadlines(records: readonly { readonly taxYear: number; readonly validThroughYear: number }[]): ReminderDeadline[] {
  const byEnd = new Map<string, number>()
  for (const record of records) {
    const endsOn = wageTaxAllowanceValidUntil(record.validThroughYear)
    byEnd.set(endsOn, Math.max(byEnd.get(endsOn) ?? record.taxYear, record.taxYear))
  }
  return [...byEnd].map(([endsOn, taxYear]) => ({ kind: 'wage-tax-allowance-expiry', taxYear, endsOn }))
}

/** The day the employer's wage-tax certificate is due for `taxYear` (§ 41b Abs. 1 EStG: by the end of February; the notice goes out on 1 March). */
export function wageTaxCertificateNoticeDay(taxYear: number): string {
  return `${taxYear + 1}-03-01`
}

/** How many days after 1 March the notice is still sent, when the run on the day itself was missed. */
export const WAGE_TAX_CERTIFICATE_NOTICE_DAYS = 7

/** @pure-helper — whether the one-off notice for `taxYear` is due on `today`: on 1 March of the next year and the days right after. */
export function isWageTaxCertificateNoticeDue(taxYear: number, today: string): boolean {
  const since = dayNumber(today) - dayNumber(wageTaxCertificateNoticeDay(taxYear))
  return since >= 0 && since < WAGE_TAX_CERTIFICATE_NOTICE_DAYS
}
