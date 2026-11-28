import type { FactoryProvider } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'
import { USER_KEY_STORE, type UserKeyStore } from '../keystore/user-key-store.js'
import { schemaFieldEncryption } from './field-encryption.js'
import { publishEmailHashSalt, resolveFieldEncryptionKey } from './field-encryption-key.js'
import { PerUserFieldKeyRing } from '../keystore/per-user-field-encryption.js'
import { PrismaService } from './prisma.service.js'
import { transactionAwareClient } from './transaction.js'

export const ENCRYPTED_PRISMA = Symbol('ENCRYPTED_PRISMA')

export type EncryptedPrismaClient = PrismaClient

export const encryptedPrismaProvider: FactoryProvider<EncryptedPrismaClient> = {
  provide: ENCRYPTED_PRISMA,
  inject: [PrismaService, { token: USER_KEY_STORE, optional: true }],
  useFactory: (prisma: PrismaService, keyStore?: UserKeyStore): EncryptedPrismaClient => {
    const { encryptionKey, decryptionKeys } = resolveFieldEncryptionKey()
    publishEmailHashSalt()
    const userKeyRing = keyStore instanceof PerUserFieldKeyRing ? keyStore : keyStore ? new PerUserFieldKeyRing({ keyStore }) : undefined
    const extended = prisma.$extends(schemaFieldEncryption({ encryptionKey, decryptionKeys, userKeyRing }))
    return transactionAwareClient(extended as unknown as PrismaClient)
  },
}
