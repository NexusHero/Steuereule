import { Module } from '@nestjs/common'
import { PrismaModule } from '../prisma/prisma.module.js'
import { DeviceController } from './device.controller.js'
import { PrismaDeviceCodeRepository } from './device-code.repository.prisma.js'
import { DEVICE_CODE_REPOSITORY } from './device-code.repository.js'
import { DeviceService } from './device.service.js'
import { RegionModule } from '../common/region/region.module.js'
import { DEVICE_SESSIONS } from './device-sessions.repository.js'
import { PrismaDeviceSessions } from './device-sessions.repository.prisma.js'
import { DeviceSessionsController } from './device-sessions.controller.js'

@Module({
  imports: [PrismaModule, RegionModule],
  controllers: [DeviceController, DeviceSessionsController],
  providers: [
    DeviceService,
    { provide: DEVICE_SESSIONS, useClass: PrismaDeviceSessions },
    { provide: DEVICE_CODE_REPOSITORY, useClass: PrismaDeviceCodeRepository },
  ],
})
export class DeviceModule {}
