import { Module } from '@nestjs/common'
import { KeystoreModule } from '../keystore/keystore.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { EnvelopeCryptoService } from './envelope-crypto.service.js'
import { PostgresByteaStorageAdapter } from './postgres-bytea-storage.adapter.js'
import { STORAGE_PORT } from './storage.port.js'

/**
 * The encrypted file store (StoragePort) and its envelope crypto. A module of its own below receipt: the
 * account deletion in auth and the export in account erase and read the stored files without the receipt
 * feature, so neither has to import receipt (ADR-0102).
 */
@Module({
  imports: [PrismaModule, KeystoreModule],
  providers: [
    EnvelopeCryptoService,
    PostgresByteaStorageAdapter,
    { provide: STORAGE_PORT, useExisting: PostgresByteaStorageAdapter },
  ],
  exports: [STORAGE_PORT, EnvelopeCryptoService],
})
export class StorageModule {}
