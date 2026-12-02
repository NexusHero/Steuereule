import { Inject, Injectable } from '@nestjs/common'
import { EMAIL_SENDER, type EmailSender } from '../auth/email-sender.js'
import type { ReminderChannelAdapter, ReminderDispatch } from './reminder-channel.js'
import { renderReminderEmail } from './reminder-message.js'

/** The e-mail channel of the reminders (ADR-0118 §6): over the same sender as the account mails. */
@Injectable()
export class EmailReminderChannel implements ReminderChannelAdapter {
  readonly channel = 'email' as const

  constructor(@Inject(EMAIL_SENDER) private readonly sender: EmailSender) {}

  async deliver(dispatch: ReminderDispatch): Promise<void> {
    const { subject, text, html, listUnsubscribe } = renderReminderEmail(dispatch)
    await this.sender.sendReminder({ to: dispatch.to, subject, text, html, listUnsubscribe })
  }
}
