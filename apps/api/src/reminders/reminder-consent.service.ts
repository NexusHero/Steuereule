import { Inject, Injectable } from '@nestjs/common'
import { REMINDER_CHANNELS, REMINDER_KINDS, type ReminderChannel, type ReminderKind } from '@steuereule/core'
import { AuditService } from '../audit/audit.service.js'
import { REMINDER_REPOSITORY, type ReminderRepository } from './reminder.repository.js'

export interface ReminderSetting {
  readonly kind: ReminderKind
  readonly channel: ReminderChannel
  readonly enabled: boolean
}

/**
 * ADR-0118 §4: the consent to reminders, per kind and channel. Off until the person switches it on; a revocation
 * keeps the row as the record of the consent. Takes effect at the next run, nothing is cached.
 */
@Injectable()
export class ReminderConsentService {
  constructor(
    @Inject(REMINDER_REPOSITORY) private readonly repository: ReminderRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async settings(userId: string): Promise<ReminderSetting[]> {
    const rows = await this.repository.listConsents(userId)
    return REMINDER_KINDS.flatMap((kind) =>
      REMINDER_CHANNELS.map((channel) => ({ kind, channel, enabled: rows.some((row) => row.kind === kind && row.channel === channel && row.revokedAt === null) })),
    )
  }

  async set(userId: string, kind: ReminderKind, channel: ReminderChannel, enabled: boolean, now = new Date()): Promise<ReminderSetting[]> {
    if (enabled) await this.repository.grant(userId, kind, channel, now)
    else await this.repository.revoke(userId, kind, channel, now)
    await this.audit.append({ userId, action: 'WRITE', resource: enabled ? 'erinnerung_einwilligung' : 'erinnerung_einwilligung_widerruf' })
    return this.settings(userId)
  }
}
