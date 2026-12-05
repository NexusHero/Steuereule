import { Body, Controller, Delete, HttpCode, Inject, Post, UseGuards } from '@nestjs/common'
import { ApiNoContentResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { ForbidAssistant } from '../auth/forbid-assistant.guard.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { CurrentSessionId } from './current-session-id.decorator.js'
import { RegisterPushDeviceDto, UnregisterPushDeviceDto } from './dto/push-device.dto.js'
import { PUSH_DEVICE_REPOSITORY, type PushDeviceRepository } from './push-device.repository.js'

/**
 * The native app's push token (ADR-0122 rule 11): registered after sign-in and bound to the session it came with, so
 * it ends with that session; removed on sign-out.
 */
@ApiTags('erinnerungen')
@Controller('v1/push-devices')
@UseGuards(UserContextGuard)
export class PushDevicesController {
  constructor(@Inject(PUSH_DEVICE_REPOSITORY) private readonly devices: PushDeviceRepository) {}

  @Post()
  @HttpCode(204)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiNoContentResponse({ description: 'The device is registered (or already was).' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async register(@CurrentUser() userId: string, @CurrentSessionId() sessionId: string, @Body() dto: RegisterPushDeviceDto): Promise<void> {
    await this.devices.register(userId, sessionId, dto.token, dto.platform, new Date())
  }

  @Delete()
  @HttpCode(204)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiNoContentResponse({ description: 'The device is removed (also when it was not registered).' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async unregister(@CurrentUser() userId: string, @Body() dto: UnregisterPushDeviceDto): Promise<void> {
    await this.devices.remove(userId, dto.token)
  }
}
