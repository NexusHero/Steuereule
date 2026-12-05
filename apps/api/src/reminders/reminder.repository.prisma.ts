import { Inject, Injectable } from '@nestjs/common'
import { isReminderChannel, isReminderKind, type ReminderChannel, type ReminderKind } from '@steuereule/core'
import { ENCRYPTED_PRISMA, type EncryptedPrismaClient } from '../prisma/encrypted-prisma.provider.js'
import type { ReminderConsentRecord, ReminderDeliveryKey, ReminderRecipient, ReminderRepository } from './reminder.repository.js'

/**
 * The encrypted client: the run needs `User.email` in clear (ADR-0109 stores it as ciphertext). The consent routes
 * run as the request's user; the run and the unsubscribe run under the `reminders` system reason (ADR-0118), set by
 * their callers, so the queries here name no identity of their own.
 */
@Injectable()
export class PrismaReminderRepository implements ReminderRepository {
  constructor(@Inject(ENCRYPTED_PRISMA) private readonly prisma: EncryptedPrismaClient) {}

  async listConsents(userId: string): Promise<ReminderConsentRecord[]> {
    const rows = await this.prisma.reminderConsent.findMany({ where: { userId }, select: { kind: true, channel: true, grantedAt: true, revokedAt: true } })
    return rows.flatMap((row) => (isReminderKind(row.kind) && isReminderChannel(row.channel) ? [{ kind: row.kind, channel: row.channel, grantedAt: row.grantedAt, revokedAt: row.revokedAt }] : []))
  }

  async grant(userId: string, kind: ReminderKind, channel: ReminderChannel, at: Date): Promise<void> {
    await this.prisma.reminderConsent.upsert({
      where: { userId_kind_channel: { userId, kind, channel } },
      create: { userId, kind, channel, grantedAt: at, revokedAt: null },
      update: { grantedAt: at, revokedAt: null },
    })
  }

  async revoke(userId: string, kind: ReminderKind, channel: ReminderChannel, at: Date): Promise<void> {
    await this.prisma.reminderConsent.updateMany({ where: { userId, kind, channel, revokedAt: null }, data: { revokedAt: at } })
  }

  async listRecipients(afterUserId: string | null, limit: number): Promise<ReminderRecipient[]> {
    const consenting = await this.prisma.reminderConsent.findMany({
      where: { revokedAt: null, ...(afterUserId === null ? {} : { userId: { gt: afterUserId } }) },
      distinct: ['userId'],
      orderBy: { userId: 'asc' },
      select: { userId: true },
      take: limit,
    })
    return this.recipientsFor(consenting.map((row) => row.userId))
  }

  async findRecipient(userId: string): Promise<ReminderRecipient | null> {
    return (await this.recipientsFor([userId]))[0] ?? null
  }

  /** The accounts among `ids` with a verified address, with their standing consents and the facts of the deadlines. */
  private async recipientsFor(ids: readonly string[]): Promise<ReminderRecipient[]> {
    if (ids.length === 0) return []
    // Only accounts with a verified address; a guest has no User row and never appears.
    const [users, consents, assessments, taxYears, prepayments, allowances, lstbs, authorisations] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...ids] }, emailVerified: true }, select: { id: true, email: true } }),
      this.prisma.reminderConsent.findMany({ where: { userId: { in: [...ids] }, revokedAt: null }, select: { userId: true, kind: true, channel: true } }),
      this.prisma.assessment.findMany({ where: { userId: { in: [...ids] }, assessmentDate: { not: null } }, select: { userId: true, taxYear: true, assessmentDate: true, status: true } }),
      this.prisma.taxYear.findMany({ where: { userId: { in: [...ids] } }, select: { userId: true, taxYear: true, status: true } }),
      this.prisma.prepaymentNotice.findMany({ where: { userId: { in: [...ids] } }, select: { userId: true, taxYear: true, amountMarch: true, amountJune: true, amountSeptember: true, amountDecember: true } }),
      this.prisma.wageTaxAllowanceRecord.findMany({ where: { userId: { in: [...ids] } }, select: { userId: true, taxYear: true, validThroughYear: true } }),
      this.prisma.lstb.findMany({ where: { userId: { in: [...ids] } }, select: { userId: true, taxYear: true } }),
      this.prisma.prefillAuthorization.findMany({ where: { userId: { in: [...ids] }, status: 'aktiv' }, select: { userId: true } }),
    ])
    const emailOf = new Map(users.map((user) => [user.id, user.email]))
    return ids.flatMap((userId) => {
      const email = emailOf.get(userId)
      const own = consents.filter((row) => row.userId === userId)
      if (email === undefined || own.length === 0) return []
      return [
        {
          userId,
          email,
          consents: own.flatMap((row) => (isReminderKind(row.kind) && isReminderChannel(row.channel) ? [{ kind: row.kind, channel: row.channel }] : [])),
          assessments: assessments.filter((row) => row.userId === userId).map(({ taxYear, assessmentDate, status }) => ({ taxYear, assessmentDate, status })),
          taxYears: taxYears.filter((row) => row.userId === userId).map(({ taxYear, status }) => ({ taxYear, status })),
          prepayment: latestPrepayment(prepayments.filter((row) => row.userId === userId)),
          wageTaxAllowances: allowances.filter((row) => row.userId === userId).map(({ taxYear, validThroughYear }) => ({ taxYear, validThroughYear })),
          lstbYears: lstbs.filter((row) => row.userId === userId).map((row) => row.taxYear),
          belegabrufActive: authorisations.some((row) => row.userId === userId),
        },
      ]
    })
  }

  async claimDelivery(key: ReminderDeliveryKey): Promise<boolean> {
    // ON CONFLICT DO NOTHING on the unique index: of two racing runs exactly one inserts, without an error that
    // would abort the transaction the identity setting runs in.
    const { count } = await this.prisma.reminderDelivery.createMany({ data: [{ ...key }], skipDuplicates: true })
    return count === 1
  }

  async markSent(key: ReminderDeliveryKey, at: Date): Promise<void> {
    await this.prisma.reminderDelivery.updateMany({ where: { ...key }, data: { sentAt: at } })
  }

  async releaseDelivery(key: ReminderDeliveryKey): Promise<void> {
    await this.prisma.reminderDelivery.deleteMany({ where: { ...key, sentAt: null } })
  }

  async deleteDeliveriesBefore(day: string): Promise<number> {
    return (await this.prisma.reminderDelivery.deleteMany({ where: { deadlineOn: { lt: day } } })).count
  }
}

/** The latest notice by year, reduced to whether it sets prepayments: an amount above zero. The amounts are not passed on. */
function latestPrepayment(rows: readonly { taxYear: number; amountMarch: string | null; amountJune: string | null; amountSeptember: string | null; amountDecember: string | null }[]): ReminderRecipient['prepayment'] {
  const latest = [...rows].sort((a, b) => b.taxYear - a.taxYear)[0]
  if (latest === undefined) return null
  const setsPrepayments = [latest.amountMarch, latest.amountJune, latest.amountSeptember, latest.amountDecember].some((amount) => amount !== null && Number(amount) > 0)
  return { taxYear: latest.taxYear, setsPrepayments }
}
