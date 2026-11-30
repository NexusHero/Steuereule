import { Module } from '@nestjs/common'
import { USER_KEY_STORE } from './user-key-store.js'
import { PrismaUserKeyStore } from './user-key-store.prisma.js'
import { PerUserFieldKeyRing } from './per-user-field-encryption.js'

/** Dedicated keystore database for receipt-file and per-user field keys (ADR-0059, ADR-0110). */
@Module({
  providers: [
    PrismaUserKeyStore,
    {
      provide: USER_KEY_STORE,
      inject: [PrismaUserKeyStore],
      useFactory: (store: PrismaUserKeyStore) => new PerUserFieldKeyRing({ keyStore: store }),
    },
  ],
  exports: [USER_KEY_STORE],
})
export class KeystoreModule {}
