import type { NOTICE_OFFSET_DAYS, ReminderChannel, ReminderKind, ReminderOffset } from '@steuereule/core'

export const REMINDER_REPOSITORY = Symbol('REMINDER_REPOSITORY')

/** One consent row (ADR-0118 §4): granted, and revoked when `revokedAt` is set. */
export interface ReminderConsentRecord {
  readonly kind: ReminderKind
  readonly channel: ReminderChannel
  readonly grantedAt: Date
  readonly revokedAt: Date | null
}

/**
 * An account the run may write to: a verified address and at least one standing consent, with the facts the
 * deadlines are computed from. Nothing else of the account is read: no amount, no name (ADR-0118 §5).
 */
export interface ReminderRecipient {
  readonly userId: string
  readonly email: string
  readonly consents: readonly { readonly kind: ReminderKind; readonly channel: ReminderChannel }[]
  readonly assessments: readonly { readonly taxYear: number; readonly assessmentDate: string | null; readonly status: string }[]
  readonly taxYears: readonly { readonly taxYear: number; readonly status: string }[]
  /**
   * The year of the latest Vorauszahlungsbescheid the account entered and whether it sets prepayments at all
   * (an amount above zero); the amounts themselves never leave the repository (ADR-0118 amendment 2026-12-04). Null without one.
   */
  readonly prepayment: { readonly taxYear: number; readonly setsPrepayments: boolean } | null
  /** The wage-tax allowances the account recorded (#650). */
  readonly wageTaxAllowances: readonly { readonly taxYear: number; readonly validThroughYear: number }[]
  /** The years with a Lohnsteuerbescheinigung entered: the certificate notice has nothing to say about them. */
  readonly lstbYears: readonly number[]
  /** An active Belegabruf authorisation: the notice of new reports covers the certificate then (ADR-0121). */
  readonly belegabrufActive: boolean
}

/** The identity of one reminder: the unique index of `ReminderDelivery` (ADR-0118 §8). */
export interface ReminderDeliveryKey {
  readonly userId: string
  readonly kind: ReminderKind
  readonly taxYear: number
  /** ISO yyyy-mm-dd. */
  readonly deadlineOn: string
  /** The days before the deadline; `NOTICE_OFFSET_DAYS` for a notice without one, logged under the day it went out. */
  readonly offsetDays: ReminderOffset | typeof NOTICE_OFFSET_DAYS
  readonly channel: ReminderChannel
}

/** The persistence seam of the reminders: the consent of a person, and the cross-account run (system path). */
export interface ReminderRepository {
  listConsents(userId: string): Promise<ReminderConsentRecord[]>
  grant(userId: string, kind: ReminderKind, channel: ReminderChannel, at: Date): Promise<void>
  /** Sets `revokedAt` on a standing consent; a missing or revoked one stays as it is. */
  revoke(userId: string, kind: ReminderKind, channel: ReminderChannel, at: Date): Promise<void>
  /** The next page of recipients after `afterUserId` (ordered by id), at most `limit`. */
  listRecipients(afterUserId: string | null, limit: number): Promise<ReminderRecipient[]>
  /** One account as the run sees it, with its verified address and standing consents; null without either. */
  findRecipient(userId: string): Promise<ReminderRecipient | null>
  /** Inserts the delivery row; false when another run holds it already (the unique index). */
  claimDelivery(key: ReminderDeliveryKey): Promise<boolean>
  markSent(key: ReminderDeliveryKey, at: Date): Promise<void>
  /** Removes the claim of a send that failed, so a later run tries again. */
  releaseDelivery(key: ReminderDeliveryKey): Promise<void>
  /** Retention (ADR-0118 §9): deletes the rows whose deadline day lies before `day`. */
  deleteDeliveriesBefore(day: string): Promise<number>
}
