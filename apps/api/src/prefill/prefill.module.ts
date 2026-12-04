import { Module } from '@nestjs/common'
import { AuditModule } from '../audit/audit.module.js'
import { AuthModule } from '../auth/auth.module.js'
import { ConfirmationModule } from '../confirmation/confirmation.module.js'
import { PrismaModule } from '../prisma/prisma.module.js'
import { ProfileModule } from '../profile/profile.module.js'
import { FakePrefillSource } from './fake-prefill-source.js'
import { prefillFakeEnabled } from '../config/prefill.js'
import { PrefillController } from './prefill.controller.js'
import { PREFILL_REPOSITORY } from './prefill.repository.js'
import { PrismaPrefillRepository } from './prefill.repository.prisma.js'
import { PrefillService } from './prefill.service.js'
import { PREFILL_SOURCE } from './prefill-source.js'
import { UnavailablePrefillSource } from './unavailable-prefill-source.js'

/**
 * The Belegabruf (ADR-0121). Off until the ERiC procedure exists: on a deployment the source is unavailable, off
 * it `BELEGABRUF_FAKE` serves synthetic reports. The ERiC adapter joins here (#660, step 10).
 */
@Module({
  imports: [PrismaModule, AuditModule, AuthModule, ConfirmationModule, ProfileModule],
  controllers: [PrefillController],
  providers: [
    PrefillService,
    { provide: PREFILL_REPOSITORY, useClass: PrismaPrefillRepository },
    { provide: PREFILL_SOURCE, useFactory: () => (prefillFakeEnabled() ? new FakePrefillSource() : new UnavailablePrefillSource()) },
  ],
  exports: [PrefillService],
})
export class PrefillModule {}
