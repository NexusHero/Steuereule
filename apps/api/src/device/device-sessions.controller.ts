import { Controller, Get, Inject, UseGuards } from '@nestjs/common'
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger'
import { CurrentUser, CurrentUserKind } from '../auth/current-user.decorator.js'
import { UserContextGuard, type UserIdKind } from '../auth/user-context.guard.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { ForbiddenError } from '../common/domain-error.js'
import { DEVICE_SESSIONS, type ActiveDevice, type DeviceSessions } from './device-sessions.repository.js'

export class DeviceSessionDto implements ActiveDevice {
  @ApiProperty({ type: String })
  id!: string

  @ApiProperty({ type: String, nullable: true })
  userAgent!: string | null

  @ApiProperty({ type: String, nullable: true, description: 'Login country, unknown after a failed lookup or null for a legacy session.' })
  region!: string | null

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: string
}

@ApiTags('device')
@Controller('v1/device')
@UseGuards(UserContextGuard)
export class DeviceSessionsController {
  constructor(@Inject(DEVICE_SESSIONS) private readonly devices: DeviceSessions) {}

  @Get('sessions')
  @RequiresAccount()
  @ApiOkResponse({ type: [DeviceSessionDto] })
  async sessions(@CurrentUser() userId: string, @CurrentUserKind() kind: UserIdKind): Promise<DeviceSessionDto[]> {
    if (kind !== 'session') throw new ForbiddenError('SESSION_REQUIRED', 'Only a signed-in device can list sessions.')
    return this.devices.list(userId, new Date())
  }
}
