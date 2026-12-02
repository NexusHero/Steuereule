import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { ReminderConsentService } from './reminder-consent.service.js'
import { REMINDER_REPOSITORY } from './reminder.repository.js'
import { PrismaReminderRepository } from './reminder.repository.prisma.js'
import { RemindersController } from './reminders.controller.js'

/** Deadline reminders (ADR-0118): the consent, the scheduled run and the channels. */
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [RemindersController],
  providers: [ReminderConsentService, { provide: REMINDER_REPOSITORY, useClass: PrismaReminderRepository }],
  exports: [REMINDER_REPOSITORY],
})
export class RemindersModule {}
