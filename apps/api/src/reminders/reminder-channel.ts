import type { DueReminder, ReminderChannel } from '@steuereule/core'

/** ADR-0121 rule 11: the weekly retrieval found new or corrected reports for these years, newest first. */
export interface PrefillNotice {
  readonly kind: 'new-tax-office-reports'
  readonly taxYears: readonly number[]
}

/** What a message is about: a deadline coming up, or reports that arrived. */
export type ReminderNotice = DueReminder | PrefillNotice

/**
 * What a channel gets to deliver (ADR-0118 §5, §6): the address, the due reminder (kind, tax year, deadline day,
 * days left) or the notice of new reports (kind, tax years) and two links. There is no field for an amount, a tax ID, a name or anything else of the account, so
 * no channel can put one into a message.
 */
export interface ReminderDispatch {
  readonly to: string
  readonly reminder: ReminderNotice
  /** Where the message leads in the app. */
  readonly appUrl: string
  /** The one-click unsubscribe of this kind on this channel (ADR-0118 §7). */
  readonly unsubscribe: ReminderUnsubscribeLinks
}

/** ADR-0118 §7: the page with the one button, and the URL a mail client posts to (RFC 8058). Both carry one token. */
export interface ReminderUnsubscribeLinks {
  readonly pageUrl: string
  readonly oneClickUrl: string
}

/** One channel of the reminders: e-mail now, web and app push as further adapters (ADR-0118 §6). */
export interface ReminderChannelAdapter {
  readonly channel: ReminderChannel
  deliver(dispatch: ReminderDispatch): Promise<void>
}

export const REMINDER_CHANNEL_ADAPTERS = Symbol('REMINDER_CHANNEL_ADAPTERS')
