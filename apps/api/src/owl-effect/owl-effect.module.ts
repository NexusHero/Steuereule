import { Module } from '@nestjs/common'
import { PrismaModule } from '../prisma/prisma.module.js'
import { OWL_EFFECT_REPOSITORY } from './owl-effect.repository.js'
import { PrismaOwlEffectRepository } from './owl-effect.repository.prisma.js'

/** The owl's recorded effect (ADR-0120): written when the user confirms a draft, read by the balance of the Verlauf. */
@Module({
  imports: [PrismaModule],
  providers: [{ provide: OWL_EFFECT_REPOSITORY, useClass: PrismaOwlEffectRepository }],
  exports: [OWL_EFFECT_REPOSITORY],
})
export class OwlEffectModule {}
