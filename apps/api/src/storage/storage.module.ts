import { Module } from '@nestjs/common'
import { KeystoreModule } from '../keystore/keystore.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { EnvelopeCryptoService } from './envelope-crypto.service.js'
import { ObjectStorageReceiptAdapter } from './object-storage.adapter.prisma.js'
import { createObjectStore, resolveReceiptStorageConfig } from './object-store-config.js'
import { OBJECT_STORE } from './object-store.js'
import { ORPHAN_OBJECT_SWEEP } from './orphan-object-sweep.js'
import { PrismaOrphanObjectSweep } from './orphan-object-sweep.prisma.js'
import { STORAGE_PORT } from './storage.port.js'

/**
 * The encrypted file store (StoragePort) and its envelope crypto. A module of its own below receipt: the
 * account deletion in auth and the export in account erase and read the stored files without the receipt
 * feature, so neither has to import receipt (ADR-0102). The bytes lie in the object store the environment
 * names (ADR-0123); a configuration that does not resolve stops the start.
 */
@Module({
  imports: [PrismaModule, KeystoreModule],
  providers: [
    EnvelopeCryptoService,
    { provide: OBJECT_STORE, useFactory: () => createObjectStore(resolveReceiptStorageConfig()) },
    ObjectStorageReceiptAdapter,
    { provide: STORAGE_PORT, useExisting: ObjectStorageReceiptAdapter },
    { provide: ORPHAN_OBJECT_SWEEP, useClass: PrismaOrphanObjectSweep },
  ],
  exports: [STORAGE_PORT, OBJECT_STORE, ORPHAN_OBJECT_SWEEP, EnvelopeCryptoService],
})
export class StorageModule {}
