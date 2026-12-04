import type { PushMessage } from './push-transport.js'
import type { ReminderNotice } from './reminder-channel.js'

/**
 * ADR-0122 rule 11: the text on the lock screen is neutral. It passes through Apple's or Google's servers, so it
 * never holds an amount, a tax ID, a name or a tax year, and it does not say which deadline it is: the person opens
 * the app to see. The deadline reminders say that something runs out; the notice says that something is new.
 */
const TITLE = 'SteuerEule'
const DEADLINE_BODY = 'Eine Frist läuft bald ab – öffne SteuerEule.'
const NEWS_BODY = 'Es gibt Neues für dich – öffne SteuerEule.'

export function renderPushMessage(reminder: ReminderNotice): PushMessage {
  return { title: TITLE, body: reminder.kind === 'new-tax-office-reports' || reminder.kind === 'wage-tax-certificate' ? NEWS_BODY : DEADLINE_BODY }
}
