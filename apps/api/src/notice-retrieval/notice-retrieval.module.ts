import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { ConfirmationModule } from '../confirmation/confirmation.module.js'
import { ProfileModule } from '../profile/profile.module.js'
import { NoticeRetrievalController } from './notice-retrieval.controller.js'
import { NoticeRetrievalService } from './notice-retrieval.service.js'
import { NOTICE_SOURCE } from './notice-source.js'
import { UnavailableNoticeSource } from './unavailable-notice-source.js'

/**
 * The electronic retrieval of the Steuerbescheid (ADR-0128). Built up to the edge: the only source says ERiC
 * is not there, so nothing is retrieved whatever the switch says. The ERiC adapter joins here.
 */
@Module({
  imports: [AuditModule, AuthModule, ConfirmationModule, ProfileModule],
  controllers: [NoticeRetrievalController],
  providers: [NoticeRetrievalService, { provide: NOTICE_SOURCE, useFactory: () => new UnavailableNoticeSource() }],
})
export class NoticeRetrievalModule {}
