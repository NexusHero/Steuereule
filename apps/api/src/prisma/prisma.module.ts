import { CaseWrites } from '../common/case-writes.js'
import { RevisionStore } from '../common/revision-store.js'
import { PostgresRevisionStore } from './revision-store.prisma.js'
import { Module } from '@nestjs/common'
import { encryptedPrismaProvider, ENCRYPTED_PRISMA, type EncryptedPrismaClient } from './encrypted-prisma.provider.js'
import { PrismaService } from './prisma.service.js'
import { KEYED_LOCK, type KeyedLock } from '../common/keyed-lock.js'
import { TRANSACTION_RUNNER } from '../common/transaction-runner.js'
import { PrismaKeyedLock, PrismaTransactionRunner, transactionAwareClient } from './transaction.js'
import { FIELD_ENCRYPTION_KEYS } from '../common/field-encryption-keys.js'
import { resolveFieldEncryptionKey } from './field-encryption-key.js'
import { KeystoreModule } from '../keystore/keystore.module.js'

/** Shared infrastructure module. */
@Module({
  imports: [KeystoreModule],
  providers: [
    CaseWrites,
    {
      provide: RevisionStore,
      inject: [KEYED_LOCK, ENCRYPTED_PRISMA],
      useFactory: (lock: KeyedLock, db: EncryptedPrismaClient) => lock.localRevisions ?? new PostgresRevisionStore(db),
    },
    // The plain client gives each query the row-level identity too (P11); it never joined a `run`.
    { provide: PrismaService, useFactory: () => transactionAwareClient(new PrismaService(), { joinTransactions: false }) },
    encryptedPrismaProvider,
    {
      provide: TRANSACTION_RUNNER,
      inject: [ENCRYPTED_PRISMA],
      useFactory: (client: EncryptedPrismaClient) => new PrismaTransactionRunner(client),
    },
    {
      // Caps counted and filled under one lock (ADR-0052 amendment 9, beta P4).
      provide: KEYED_LOCK,
      inject: [ENCRYPTED_PRISMA],
      useFactory: (client: EncryptedPrismaClient) => new PrismaKeyedLock(client),
    },
    // The same keys the encrypted client uses; the owl's Redis run log derives its key from them (H2-9).
    { provide: FIELD_ENCRYPTION_KEYS, useFactory: () => resolveFieldEncryptionKey() },
  ],
  exports: [CaseWrites, RevisionStore, PrismaService, ENCRYPTED_PRISMA, TRANSACTION_RUNNER, KEYED_LOCK, FIELD_ENCRYPTION_KEYS],
})
export class PrismaModule {}
