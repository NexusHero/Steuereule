import { Module } from '@nestjs/common'
import { resolveWebAppUrl } from '../auth/better-auth-env.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { InterviewModule } from '../interview/interview.module.js'
import { UnlockController } from './unlock.controller.js'
import { UNLOCK_REPOSITORY } from './unlock.repository.js'
import { PrismaUnlockRepository } from './unlock.repository.prisma.js'
import { UnlockService, WEB_APP_URL_TOKEN } from './unlock.service.js'
import { resolveStoreVerifiers, storeTestPurchasesAllowed } from './store-config.js'
import { STORE_INTENT_REPOSITORY } from './store-intent.repository.js'
import { PrismaStoreIntentRepository } from './store-intent.repository.prisma.js'
import { STORE_TEST_PURCHASES_ALLOWED, StorePurchaseService } from './store-purchase.service.js'
import { STORE_VERIFIERS } from './store-verifier.js'
import { resolvePaymentProvider } from './fake-payment-provider.js'
import { PAYMENT_PROVIDER, type PaymentProvider } from './payment-provider.js'

@Module({
  imports: [PrismaModule, InterviewModule],
  controllers: [UnlockController],
  providers: [
    UnlockService,
    StorePurchaseService,
    { provide: STORE_INTENT_REPOSITORY, useClass: PrismaStoreIntentRepository },
    { provide: STORE_VERIFIERS, useFactory: () => resolveStoreVerifiers() },
    { provide: STORE_TEST_PURCHASES_ALLOWED, useFactory: () => storeTestPurchasesAllowed() },
    { provide: UNLOCK_REPOSITORY, useClass: PrismaUnlockRepository },
    {
      provide: PAYMENT_PROVIDER,
      useFactory: (): PaymentProvider | null => resolvePaymentProvider(),
    },
    { provide: WEB_APP_URL_TOKEN, useFactory: () => resolveWebAppUrl() },
  ],
  exports: [UnlockService],
})
export class UnlockModule {}
