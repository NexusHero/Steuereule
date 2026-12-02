import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { TaxCaseModule } from '../tax-case/tax-case.module.js'
import { TaxClassComparisonController } from './tax-class-comparison.controller.js'
import { TaxClassComparisonService } from './tax-class-comparison.service.js'

@Module({
  imports: [AuditModule, TaxCaseModule],
  controllers: [TaxClassComparisonController],
  providers: [TaxClassComparisonService],
  exports: [TaxClassComparisonService],
})
export class TaxClassComparisonModule {}
