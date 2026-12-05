import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { KiModule } from '../ki/ki.module.js'
import { MalwareScanModule } from '../malware-scan/malware-scan.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { AutoReceiptParseStrategy } from './parse/auto-receipt-parse.strategy.js'
import { DocumentParseRegistry } from './parse/document-parse.registry.js'
import { ReceiptParseController } from './receipt-parse.controller.js'
import { ReceiptParseService } from './receipt-parse.service.js'
import { ReceiptReassignService } from './receipt-reassign.service.js'
import { ReceiptStorageModule } from './receipt-storage.module.js'
import { ReceiptController } from './receipt.controller.js'
import { ReceiptService } from './receipt.service.js'
import { UploadAdmission } from './upload-admission.js'

@Module({
  imports: [PrismaModule, ReceiptStorageModule, AuditModule, KiModule, MalwareScanModule],
  controllers: [ReceiptController, ReceiptParseController],
  providers: [UploadAdmission, ReceiptService, ReceiptParseService, ReceiptReassignService, DocumentParseRegistry, AutoReceiptParseStrategy],
  // UploadAdmission: the MCP upload (beleg_hochladen) takes the same slots as the REST route.
  exports: [ReceiptStorageModule, ReceiptService, DocumentParseRegistry, UploadAdmission],
})
export class ReceiptModule {}
