import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, UseGuards } from '@nestjs/common'
import { ApiBody, ApiNoContentResponse, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { ForbidAssistant } from '../auth/forbid-assistant.guard.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { ActiveTimeService } from './active-time.service.js'
import { ActiveTimeResponseDto, AddActiveTimeDto, SetActiveTimeTrackingDto } from './dto/active-time.dto.js'

/** The active time of the Verlauf's „Ersparnis pro Stunde“ (ADR-0126 §6); only the user, never an assistant, adds or changes it. */
@ApiTags('aktive-zeit')
@Controller('v1')
@UseGuards(UserContextGuard)
export class ActiveTimeController {
  constructor(@Inject(ActiveTimeService) private readonly service: ActiveTimeService) {}

  @Post('steuerjahre/:jahr/aktive-zeit')
  @HttpCode(204)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiParam({ name: 'jahr', type: Number, example: 2026 })
  @ApiBody({ type: AddActiveTimeDto })
  @ApiNoContentResponse({ description: 'Counted, or ignored while the user has not answered the notice or switched the counting off.' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async add(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number, @Body() dto: AddActiveTimeDto): Promise<void> {
    await this.service.add(userId, year, dto.minutes)
  }

  @Get('aktive-zeit')
  @RequiresAccount()
  @ApiOkResponse({ type: ActiveTimeResponseDto })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  state(@CurrentUser() userId: string): Promise<ActiveTimeResponseDto> {
    return this.service.state(userId)
  }

  @Put('aktive-zeit')
  @HttpCode(200)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiBody({ type: SetActiveTimeTrackingDto })
  @ApiOkResponse({ type: ActiveTimeResponseDto })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  setTracking(@CurrentUser() userId: string, @Body() dto: SetActiveTimeTrackingDto): Promise<ActiveTimeResponseDto> {
    return this.service.setTracking(userId, dto.tracking)
  }

  @Delete('aktive-zeit')
  @HttpCode(200)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiOkResponse({ type: ActiveTimeResponseDto, description: 'Every counted minute is deleted; the switch stays as it is.' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  deleteAll(@CurrentUser() userId: string): Promise<ActiveTimeResponseDto> {
    return this.service.deleteAll(userId)
  }
}
