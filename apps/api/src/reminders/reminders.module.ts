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
import { resolvePushTransports } from './push-config.js'
import { PUSH_DEVICE_REPOSITORY, type PushDeviceRepository } from './push-device.repository.js'
import { PrismaPushDeviceRepository } from './push-device.repository.prisma.js'
import { PushDevicesController } from './push-devices.controller.js'
import { PushReminderChannel } from './push-reminder-channel.js'
import { PUSH_TRANSPORTS, type PushTransports } from './push-transport.js'
import { WebPushReminderChannel } from './web-push-reminder-channel.js'
import { WEB_PUSH_SUBSCRIPTION_REPOSITORY, type WebPushSubscriptionRepository } from './web-push-subscription.repository.js'
import { PrismaWebPushSubscriptionRepository } from './web-push-subscription.repository.prisma.js'
import { WebPushSubscriptionsController } from './web-push-subscriptions.controller.js'
import { resolveWebPushTransport, WEB_PUSH_TRANSPORT, type WebPushTransport } from './web-push-transport.js'
import { RemindersController } from './reminders.controller.js'
import { resolveSchedulerAuth, SchedulerTokenVerifier } from '../auth/scheduler-token.js'
import { UnsubscribeTokens } from './unsubscribe-token.js'

/** Deadline reminders (ADR-0118) and the notice of new reports (ADR-0121): the consent, the scheduled run with the weekly Belegabruf, the one-click unsubscribe and the channels. */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule, PrefillModule],
  controllers: [RemindersController, PushDevicesController, WebPushSubscriptionsController, ReminderUnsubscribeController, ReminderRunController],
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
    { provide: PUSH_DEVICE_REPOSITORY, useClass: PrismaPushDeviceRepository },
    { provide: WEB_PUSH_SUBSCRIPTION_REPOSITORY, useClass: PrismaWebPushSubscriptionRepository },
    // Real transports only when their values are set (ADR-0122 rule 11, ADR-0118 amendment); otherwise the channel is not offered.
    { provide: PUSH_TRANSPORTS, useFactory: (): PushTransports => resolvePushTransports() },
    { provide: WEB_PUSH_TRANSPORT, useFactory: (): WebPushTransport | null => resolveWebPushTransport() ?? null },
    {
      provide: REMINDER_CHANNEL_ADAPTERS,
      useFactory: (email: EmailReminderChannel, devices: PushDeviceRepository, transports: PushTransports, subscriptions: WebPushSubscriptionRepository, webPush: WebPushTransport | null) => [
        email,
        ...(transports.ios || transports.android ? [new PushReminderChannel(devices, transports)] : []),
        ...(webPush ? [new WebPushReminderChannel(subscriptions, webPush)] : []),
      ],
      inject: [EmailReminderChannel, PUSH_DEVICE_REPOSITORY, PUSH_TRANSPORTS, WEB_PUSH_SUBSCRIPTION_REPOSITORY, WEB_PUSH_TRANSPORT],
    },
  ],
  exports: [REMINDER_REPOSITORY],
})
export class RemindersModule {}
