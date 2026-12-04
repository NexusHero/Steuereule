import { appealDeadline } from './assessment'
import { dayNumber, filingDeadlineFor, isSupportedDeadlineYear } from './deadlines'
import { isTaxYearStatus, type TaxYearStatus } from './tax-year-status'

/** The kinds of reminder about a deadline (ADR-0118 §1), each with its source function below. */
export type DeadlineReminderKind = 'objection-deadline' | 'filing-deadline'
export const DEADLINE_REMINDER_KINDS: readonly DeadlineReminderKind[] = ['objection-deadline', 'filing-deadline']

/**
 * The kinds of reminder (ADR-0118 §1): a closed set, extended by a new value. Besides the deadlines, the notice that
 * the weekly Belegabruf found new or corrected reports (ADR-0121 rule 11); it has no deadline and is sent by the
 * retrieval, not by the deadline planner.
 */
export type ReminderKind = DeadlineReminderKind | 'new-tax-office-reports'
export const REMINDER_KINDS: readonly ReminderKind[] = ['objection-deadline', 'filing-deadline', 'new-tax-office-reports']

/** The channels a reminder goes out on (ADR-0118 §6): e-mail, and the native apps' push (ADR-0122 rule 11). Web push may follow. */
export type ReminderChannel = 'email' | 'push'
export const REMINDER_CHANNELS: readonly ReminderChannel[] = ['email', 'push']

/** Days before the deadline a reminder is sent, fixed for the first cut (ADR-0118 §1). */
export type ReminderOffset = 7 | 1
export const REMINDER_OFFSETS_DAYS: readonly ReminderOffset[] = [7, 1]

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

/** A reminder due on a day: its deadline, which of the two it is and the whole days left. */
export interface DueReminder extends ReminderDeadline {
  readonly offsetDays: ReminderOffset
  readonly remainingDays: number
}

/**
 * @pure-helper — the window of each reminder (ADR-0118 §3): the 7-day one while more than one and at most seven
 * days are left, the 1-day one on the day before and on the day. A missed run or a late consent still sends the
 * reminder of the window it falls in.
 */
export function dueReminderOffset(remainingDays: number): ReminderOffset | null {
  if (remainingDays > 7 || remainingDays < 0) return null
  return remainingDays > 1 ? 7 : 1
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
  const offsetDays = dueReminderOffset(remainingDays)
  return offsetDays === null ? null : { ...deadline, offsetDays, remainingDays }
}
