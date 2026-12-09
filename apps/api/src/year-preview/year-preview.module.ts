import { Module } from '@nestjs/common'
import { todayIso } from '@steuereule/core'
import { AuditModule } from '../audit/audit.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { BusinessModule } from '../business/business.module.js'
import { TaxCaseModule } from '../tax-case/tax-case.module.js'
import { YearPreviewController } from './year-preview.controller.js'
import { YEAR_PREVIEW_TODAY, YearPreviewService } from './year-preview.service.js'

/** The preview of the running tax year (ADR-0129): reads the tax case and the estimate, owns no table. */
@Module({
  imports: [AuditModule, AuthModule, TaxCaseModule, BusinessModule],
  controllers: [YearPreviewController],
  providers: [YearPreviewService, { provide: YEAR_PREVIEW_TODAY, useValue: () => todayIso() }],
  exports: [YearPreviewService],
})
export class YearPreviewModule {}
