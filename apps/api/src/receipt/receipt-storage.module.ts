import { Module } from '@nestjs/common'
import { PrismaModule } from '../prisma/prisma.module.js'
import { StorageModule } from '../storage/storage.module.js'
import { RECEIPT_REPOSITORY } from './receipt.repository.js'
import { PrismaReceiptRepository } from './receipt.repository.prisma.js'

/** The receipt records, and the file store they point into (re-exported from StorageModule). */
@Module({
  imports: [PrismaModule, StorageModule],
  providers: [{ provide: RECEIPT_REPOSITORY, useClass: PrismaReceiptRepository }],
  exports: [RECEIPT_REPOSITORY, StorageModule],
})
export class ReceiptStorageModule {}
