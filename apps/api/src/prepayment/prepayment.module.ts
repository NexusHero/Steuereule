import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { BusinessModule } from '../business/business.module.js'
import { InterviewModule } from '../interview/interview.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { TaxCaseModule } from '../tax-case/tax-case.module.js'
import { PrepaymentController } from './prepayment.controller.js'
import { PREPAYMENT_NOTICE_REPOSITORY } from './prepayment-notice.repository.js'
import { PrismaPrepaymentNoticeRepository } from './prepayment-notice.repository.prisma.js'
import { prepaymentClockFrom } from './prepayment-clock.js'
import { PREPAYMENT_CLOCK, PREPAYMENT_ESTIMATE, PrepaymentService } from './prepayment.service.js'
import { ProjectedTaxEstimate } from './projected-tax-estimate.js'

/** The notice on income tax prepayments and the proposal to adjust them (§ 37 Abs. 3 EStG, ADR-0119). */
@Module({
  imports: [PrismaModule, AuditModule, TaxCaseModule, BusinessModule, InterviewModule],
  controllers: [PrepaymentController],
  providers: [
    PrepaymentService,
    { provide: PREPAYMENT_NOTICE_REPOSITORY, useClass: PrismaPrepaymentNoticeRepository },
    { provide: PREPAYMENT_ESTIMATE, useClass: ProjectedTaxEstimate },
    { provide: PREPAYMENT_CLOCK, useFactory: () => prepaymentClockFrom() },
  ],
  exports: [PrepaymentService, PREPAYMENT_NOTICE_REPOSITORY],
})
export class PrepaymentModule {}
