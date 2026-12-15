import type { FactoryProvider } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import { PerUserFieldKeyRing } from '../keystore/per-user-field-encryption.js'
import { USER_KEY_STORE, type UserKeyStore } from '../keystore/user-key-store.js'
import { taxMoneyStorage } from './tax-money-storage.js'
import { resolvePerUserFieldEncryptionStage, schemaFieldEncryption } from './field-encryption.js'
import { publishEmailHashSalt, resolveFieldEncryptionKey } from './field-encryption-key.js'
import { PrismaService } from './prisma.service.js'
import { transactionAwareClient } from './transaction.js'

export const ENCRYPTED_PRISMA = Symbol('ENCRYPTED_PRISMA')

export type EncryptedPrismaClient = PrismaClient

/**
 * The encrypting client. `FIELD_ENCRYPTION_PER_USER` picks the stage of ADR-0110: `off` runs the global-key
 * library alone, `read` (default) reads both schemes and writes the global one, `write` writes under the row
 * owner's keystore key. Each stage can go back to the one before without losing a row.
 */
export const encryptedPrismaProvider: FactoryProvider<EncryptedPrismaClient> = {
  provide: ENCRYPTED_PRISMA,
  inject: [PrismaService, { token: USER_KEY_STORE, optional: true }],
  useFactory: (prisma: PrismaService, keyStore?: UserKeyStore): EncryptedPrismaClient => {
    const { encryptionKey, decryptionKeys } = resolveFieldEncryptionKey()
    publishEmailHashSalt()
    const stage = resolvePerUserFieldEncryptionStage()
    const userKeyRing = stage === 'off' || !keyStore ? undefined : keyStore instanceof PerUserFieldKeyRing ? keyStore : new PerUserFieldKeyRing({ keyStore })
    const extended = prisma.$extends(taxMoneyStorage()).$extends(schemaFieldEncryption({ encryptionKey, decryptionKeys, userKeyRing, writePerUser: stage === 'write' }))
    return transactionAwareClient(extended as unknown as PrismaClient)
  },
}
