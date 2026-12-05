import type { ReminderChannel, ReminderKind } from '@steuereule/core'
import type { ReminderConsentRecord, ReminderDeliveryKey, ReminderRecipient, ReminderRepository } from '../../src/reminders/reminder.repository.js'

interface StoredConsent extends ReminderConsentRecord {
  readonly userId: string
}

export interface FakeAccount {
  readonly email: string
  readonly emailVerified: boolean
  readonly assessments: ReminderRecipient['assessments']
  readonly taxYears: ReminderRecipient['taxYears']
  readonly prepayment?: ReminderRecipient['prepayment']
  readonly wageTaxAllowances?: ReminderRecipient['wageTaxAllowances']
  readonly lstbYears?: ReminderRecipient['lstbYears']
  readonly belegabrufActive?: boolean
}

const keyOf = (key: ReminderDeliveryKey) => [key.userId, key.kind, key.taxYear, key.deadlineOn, key.offsetDays, key.channel].join('|')

/** In memory, with the semantics of the Prisma adapter: one claim per key, recipients only verified and consenting. */
export class FakeReminderRepository implements ReminderRepository {
  readonly consents: StoredConsent[] = []
  readonly accounts = new Map<string, FakeAccount>()
  /** key → sentAt (null while claimed and not sent). */
  readonly deliveries = new Map<string, { key: ReminderDeliveryKey; sentAt: Date | null }>()

  listConsents(userId: string): Promise<ReminderConsentRecord[]> {
    return Promise.resolve(this.consents.filter((row) => row.userId === userId).map(({ kind, channel, grantedAt, revokedAt }) => ({ kind, channel, grantedAt, revokedAt })))
  }

  grant(userId: string, kind: ReminderKind, channel: ReminderChannel, at: Date): Promise<void> {
    const index = this.consents.findIndex((row) => row.userId === userId && row.kind === kind && row.channel === channel)
    const row = { userId, kind, channel, grantedAt: at, revokedAt: null }
    if (index === -1) this.consents.push(row)
    else this.consents[index] = row
    return Promise.resolve()
  }

  revoke(userId: string, kind: ReminderKind, channel: ReminderChannel, at: Date): Promise<void> {
    const index = this.consents.findIndex((row) => row.userId === userId && row.kind === kind && row.channel === channel && row.revokedAt === null)
    if (index !== -1) this.consents[index] = { ...this.consents[index]!, revokedAt: at }
    return Promise.resolve()
  }

  listRecipients(afterUserId: string | null, limit: number): Promise<ReminderRecipient[]> {
    const ids = [...new Set(this.consents.filter((row) => row.revokedAt === null).map((row) => row.userId))]
      .sort()
      .filter((id) => afterUserId === null || id > afterUserId)
      .slice(0, limit)
    return Promise.resolve(
      ids.flatMap((userId) => {
        const account = this.accounts.get(userId)
        if (account === undefined || !account.emailVerified) return []
        const consents = this.consents.filter((row) => row.userId === userId && row.revokedAt === null).map(({ kind, channel }) => ({ kind, channel }))
        return [{ userId, email: account.email, consents, assessments: account.assessments, taxYears: account.taxYears, prepayment: account.prepayment ?? null, wageTaxAllowances: account.wageTaxAllowances ?? [], lstbYears: account.lstbYears ?? [], belegabrufActive: account.belegabrufActive ?? false }]
      }),
    )
  }

  async findRecipient(userId: string): Promise<ReminderRecipient | null> {
    return (await this.listRecipients(null, Number.MAX_SAFE_INTEGER)).find((recipient) => recipient.userId === userId) ?? null
  }

  claimDelivery(key: ReminderDeliveryKey): Promise<boolean> {
    if (this.deliveries.has(keyOf(key))) return Promise.resolve(false)
    this.deliveries.set(keyOf(key), { key, sentAt: null })
    return Promise.resolve(true)
  }

  markSent(key: ReminderDeliveryKey, at: Date): Promise<void> {
    const row = this.deliveries.get(keyOf(key))
    if (row) row.sentAt = at
    return Promise.resolve()
  }

  releaseDelivery(key: ReminderDeliveryKey): Promise<void> {
    if (this.deliveries.get(keyOf(key))?.sentAt === null) this.deliveries.delete(keyOf(key))
    return Promise.resolve()
  }

  deleteDeliveriesBefore(day: string): Promise<number> {
    let count = 0
    for (const [id, row] of this.deliveries) {
      if (row.key.deadlineOn < day) {
        this.deliveries.delete(id)
        count += 1
      }
    }
    return Promise.resolve(count)
  }
}
