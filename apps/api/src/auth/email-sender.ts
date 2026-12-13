export interface VerificationEmail {
  to: string
  subject: string
  url: string
  enrolmentCode?: string
  reissue?: boolean
  migration?: boolean
  recovery?: boolean
  token: string
}

/** Account notices and recovery reminders link only to sign-in. They never carry credentials. */
export interface ExistingAccountNotice {
  kind?: 'provider-retired' | 'key-expiry' | 'key-renewed' | 'passkeys-replaced'
  to: string
  subject: string
  /** The web app's sign-in screen, where "forgot password" lives. */
  url: string
}

/**
 * ADR-0030: the account was never verified and will be deleted. Sent twice — about a week before (T-7) and
 * about a day before (T-1); the deadline is a floor ("in about"), never a date, because the sweep rides on
 * traffic (ADR-0029). Carries no token: the link is the sign-in screen, where the user can verify and export.
 */
export interface UnverifiedAccountWarning {
  to: string
  subject: string
  url: string
  final: boolean
}

/**
 * ADR-0118: a deadline reminder, rendered by the reminders module. `listUnsubscribe` is the one-click URL that goes
 * into the List-Unsubscribe and List-Unsubscribe-Post headers (RFC 8058), so a mail client can offer it.
 */
export interface ReminderEmail {
  to: string
  subject: string
  text: string
  html: string
  listUnsubscribe: string
}

/** The headers of RFC 8058 one-click unsubscribe, the same over every transport. */
export function listUnsubscribeHeaders(url: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
}

export const EMAIL_SENDER = Symbol('EMAIL_SENDER')

/** The email-delivery seam. */
export interface EmailSender {
  sendVerificationEmail(email: VerificationEmail): Promise<void>
  sendPasswordResetEmail(email: VerificationEmail): Promise<void>
  sendExistingAccountNotice(email: ExistingAccountNotice): Promise<void>
  sendUnverifiedAccountWarning(email: UnverifiedAccountWarning): Promise<void>
  sendReminder(email: ReminderEmail): Promise<void>
}
