import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { todayInBerlin } from '../deadlines/deadlines.service.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { TaxCaseModule } from '../tax-case/tax-case.module.js'
import { TaxEstimateModule } from '../tax-estimate/tax-estimate.module.js'
import { WageTaxAllowanceController } from './wage-tax-allowance.controller.js'
import { WAGE_TAX_ALLOWANCE_REPOSITORY, WAGE_TAX_ALLOWANCE_TODAY } from './wage-tax-allowance.repository.js'
import { PrismaWageTaxAllowanceRepository } from './wage-tax-allowance.repository.prisma.js'
import { WageTaxAllowanceService } from './wage-tax-allowance.service.js'

@Module({
  imports: [PrismaModule, AuditModule, TaxCaseModule, TaxEstimateModule],
  controllers: [WageTaxAllowanceController],
  providers: [
    WageTaxAllowanceService,
    { provide: WAGE_TAX_ALLOWANCE_REPOSITORY, useClass: PrismaWageTaxAllowanceRepository },
    { provide: WAGE_TAX_ALLOWANCE_TODAY, useValue: () => todayInBerlin() },
  ],
})
export class WageTaxAllowanceModule {}
