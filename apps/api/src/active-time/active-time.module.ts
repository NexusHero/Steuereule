import { Module } from '@nestjs/common'
import { PrismaModule } from '../prisma/prisma.module.js'
import { ActiveTimeController } from './active-time.controller.js'
import { ACTIVE_TIME_REPOSITORY } from './active-time.repository.js'
import { PrismaActiveTimeRepository } from './active-time.repository.prisma.js'
import { ActiveTimeService } from './active-time.service.js'

@Module({
  imports: [PrismaModule],
  controllers: [ActiveTimeController],
  providers: [ActiveTimeService, { provide: ACTIVE_TIME_REPOSITORY, useClass: PrismaActiveTimeRepository }],
  exports: [ACTIVE_TIME_REPOSITORY],
})
export class ActiveTimeModule {}
