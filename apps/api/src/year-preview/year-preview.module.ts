import { ReceiptModule } from '../receipt/receipt.module.js'
import { LetterRelease } from './letter-release.js'
import { DRAFT_STORE, YearDraftService } from './year-draft.service.js'
import { YearDraftController } from './year-draft.controller.js'
import { PrismaYearDraftRepository } from './year-draft.repository.prisma.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { LinkModule } from '../link/link.module.js'
import { Module } from '@nestjs/common'
import { todayIso } from '@steuereule/core'
import { AuditModule } from '../audit/audit.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { BusinessModule } from '../business/business.module.js'
import { TaxCaseModule } from '../tax-case/tax-case.module.js'
import { YearPreviewController } from './year-preview.controller.js'
import { YEAR_PREVIEW_TODAY, YearPreviewService } from './year-preview.service.js'

/** The preview of the running tax year (ADR-0129): reads the tax case and the estimate alongside private drafts. */
@Module({
  imports: [ReceiptModule, PrismaModule, LinkModule, AuditModule, AuthModule, TaxCaseModule, BusinessModule],
  controllers: [YearDraftController, YearPreviewController],
  providers: [LetterRelease, YearDraftService, { provide: DRAFT_STORE, useClass: PrismaYearDraftRepository }, YearPreviewService, { provide: YEAR_PREVIEW_TODAY, useValue: () => todayIso() }],
  exports: [YearPreviewService],
})
export class YearPreviewModule {}
