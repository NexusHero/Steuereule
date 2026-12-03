import { Inject, Injectable, Logger } from '@nestjs/common'
import { resolveBetterAuthUrl, resolveWebAppUrl } from '../auth/better-auth-env.js'
import { AuditService } from '../audit/audit.service.js'
import { withSystemDatabaseAccess } from '../common/database-identity.js'
import { PrefillService } from '../prefill/prefill.service.js'
import { REMINDER_CHANNEL_ADAPTERS, type ReminderChannelAdapter } from './reminder-channel.js'
import { ReminderPlanner, type ReminderRunResult } from './reminder-planner.js'
import { REMINDER_REPOSITORY, type ReminderRepository } from './reminder.repository.js'
import { UnsubscribeTokens, type UnsubscribeTarget } from './unsubscribe-token.js'

export const UNSUBSCRIBE_TOKENS = Symbol('UNSUBSCRIBE_TOKENS')

/** What one scheduled run did: the deadline reminders and the weekly Belegabruf with its notices. Counts only. */
export interface ScheduledRunResult extends ReminderRunResult {
  readonly prefill: {
    readonly retrieved: number
    readonly failed: number
    /** Accounts whose retrieval found new or corrected reports. */
    readonly changed: number
    readonly noticesSent: number
    readonly noticesAlreadyClaimed: number
    readonly noticesFailed: number
  }
}

/** The web app's page with the one button (ADR-0118 §7). */
export const UNSUBSCRIBE_PAGE_PATH = '/erinnerungen/abmelden'
/** The API route a mail client posts to (RFC 8058). */
export const UNSUBSCRIBE_ROUTE_PATH = '/v1/erinnerungen/abmelden'

/**
 * The reminder run and the unsubscribe over every account (ADR-0118 §7, §8). Both cross accounts or have no session,
 * so both run under the `reminders` system reason; the run reads only what the planner needs (address, consents,
 * Bescheid dates and states, tax-year states).
 */
@Injectable()
export class ReminderRunService {
  private readonly logger = new Logger(ReminderRunService.name)
  private readonly planner: ReminderPlanner

  constructor(
    @Inject(REMINDER_REPOSITORY) private readonly repository: ReminderRepository,
    @Inject(REMINDER_CHANNEL_ADAPTERS) channels: ReminderChannelAdapter[],
    @Inject(UNSUBSCRIBE_TOKENS) private readonly tokens: UnsubscribeTokens,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PrefillService) private readonly prefill: Pick<PrefillService, 'retrieveDue'>,
  ) {
    const webApp = resolveWebAppUrl()
    const api = resolveBetterAuthUrl()
    this.planner = new ReminderPlanner(repository, channels, {
      appUrl: webApp,
      unsubscribe: (key) => {
        const token = encodeURIComponent(this.tokens.sign(key))
        return { pageUrl: `${webApp}${UNSUBSCRIBE_PAGE_PATH}?token=${token}`, oneClickUrl: `${api}${UNSUBSCRIBE_ROUTE_PATH}?token=${token}` }
      },
    })
  }

  /**
   * The scheduled run: the deadline reminders, then the weekly Belegabruf of the accounts it is due for (ADR-0121
   * rule 8), then the notice to those whose retrieval found something (rule 11). The retrieval sets its own
   * database identity, each account's own; only the reminders run on the system path.
   */
  async run(now = new Date()): Promise<ScheduledRunResult> {
    const reminders = await withSystemDatabaseAccess('reminders', () => this.planner.run(now))
    const retrieval = await this.prefill.retrieveDue(now)
    const notices = await withSystemDatabaseAccess('reminders', () => this.planner.notifyPrefill(retrieval.changed, now))
    const result: ScheduledRunResult = {
      ...reminders,
      prefill: { retrieved: retrieval.retrieved, failed: retrieval.failed, changed: retrieval.changed.length, noticesSent: notices.sent, noticesAlreadyClaimed: notices.alreadyClaimed, noticesFailed: notices.failed },
    }
    this.logger.log(`Reminder run: ${JSON.stringify(result)}`)
    return result
  }

  /** Revokes the consent the token names; null for a token this server did not sign. */
  async unsubscribe(token: string, now = new Date()): Promise<UnsubscribeTarget | null> {
    const target = this.tokens.verify(token)
    if (target === null) return null
    await withSystemDatabaseAccess('reminders', async () => {
      await this.repository.revoke(target.userId, target.kind, target.channel, now)
      await this.audit.append({ userId: target.userId, action: 'WRITE', resource: 'erinnerung_einwilligung_widerruf' })
    })
    return target
  }
}
