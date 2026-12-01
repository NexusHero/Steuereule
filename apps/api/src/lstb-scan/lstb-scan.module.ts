import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { KiModule } from '../ki/ki.module.js'
import { LinkModule } from '../link/link.module.js'
import { LstbModule } from '../lstb/lstb.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { ReceiptModule } from '../receipt/receipt.module.js'
import { LstbScanController } from './lstb-scan.controller.js'
import { LstbScanParseStrategy } from './lstb-scan.parse-strategy.js'
import { LstbScanService } from './lstb-scan.service.js'

/**
 * LStB scan & pre-fill (#444). Orchestrates the receipt and LStB modules through their public services
 * and stages its drafts through DOCUMENT_STAGING (bound by AdvisorPortsModule); none of them depends on
 * this module (dependencies point inwards only).
 */
@Module({
  imports: [PrismaModule, AuditModule, KiModule, LinkModule, LstbModule, ReceiptModule],
  controllers: [LstbScanController],
  providers: [LstbScanService, LstbScanParseStrategy],
})
export class LstbScanModule {}
