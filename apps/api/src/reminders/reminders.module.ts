import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { resolveBetterAuthSecret } from '../auth/better-auth-env.js'
import { PrefillModule } from '../prefill/prefill.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { EmailReminderChannel } from './email-reminder-channel.js'
import { REMINDER_CHANNEL_ADAPTERS } from './reminder-channel.js'
import { ReminderConsentService } from './reminder-consent.service.js'
import { ReminderRunController, SCHEDULER_TOKEN_VERIFIER } from './reminder-run.controller.js'
import { ReminderRunService, UNSUBSCRIBE_TOKENS } from './reminder-run.service.js'
import { ReminderUnsubscribeController } from './reminder-unsubscribe.controller.js'
import { REMINDER_REPOSITORY } from './reminder.repository.js'
import { PrismaReminderRepository } from './reminder.repository.prisma.js'
import { RemindersController } from './reminders.controller.js'
import { resolveSchedulerAuth, SchedulerTokenVerifier } from './scheduler-token.js'
import { UnsubscribeTokens } from './unsubscribe-token.js'

/** Deadline reminders (ADR-0118) and the notice of new reports (ADR-0121): the consent, the scheduled run with the weekly Belegabruf, the one-click unsubscribe and the channels. */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule, PrefillModule],
  controllers: [RemindersController, ReminderUnsubscribeController, ReminderRunController],
  providers: [
    ReminderConsentService,
    ReminderRunService,
    { provide: REMINDER_REPOSITORY, useClass: PrismaReminderRepository },
    { provide: UNSUBSCRIBE_TOKENS, useFactory: () => new UnsubscribeTokens(resolveBetterAuthSecret()) },
    {
      provide: SCHEDULER_TOKEN_VERIFIER,
      useFactory: () => {
        const config = resolveSchedulerAuth()
        return config ? new SchedulerTokenVerifier(config) : null
      },
    },
    EmailReminderChannel,
    // Push (web, app) joins here as further adapters (ADR-0118 §6).
    { provide: REMINDER_CHANNEL_ADAPTERS, useFactory: (email: EmailReminderChannel) => [email], inject: [EmailReminderChannel] },
  ],
  exports: [REMINDER_REPOSITORY],
})
export class RemindersModule {}
