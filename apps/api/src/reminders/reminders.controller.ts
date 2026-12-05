import { Body, Controller, Get, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common'
import { ApiBody, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { REMINDER_CHANNELS, REMINDER_KINDS, type ReminderChannel, type ReminderKind } from '@steuereule/core'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { ForbidAssistant } from '../auth/forbid-assistant.guard.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { RequiresVerifiedEmail } from '../auth/requires-verified-email.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ReminderSettingsResponseDto, SetReminderDto } from './dto/reminders.dto.js'
import { ParseReminderChannelPipe, ParseReminderKindPipe } from './reminder-params.pipe.js'
import { ReminderConsentService } from './reminder-consent.service.js'

/** The profile's reminder switches (ADR-0118 §4). */
@ApiTags('erinnerungen')
@Controller('v1/erinnerungen')
@UseGuards(UserContextGuard)
export class RemindersController {
  constructor(@Inject(ReminderConsentService) private readonly consent: ReminderConsentService) {}

  @Get()
  @RequiresAccount()
  @ApiOkResponse({ type: ReminderSettingsResponseDto, description: 'Which reminders the account receives, per kind and channel.' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async getSettings(@CurrentUser() userId: string): Promise<ReminderSettingsResponseDto> {
    return { settings: await this.consent.settings(userId) }
  }

  /** Only the person switches a reminder on or off, never an assistant acting for them; e-mail needs a verified address. */
  @Put(':kind/:channel')
  @HttpCode(200)
  @RequiresAccount()
  @RequiresVerifiedEmail()
  @ForbidAssistant()
  @ApiParam({ name: 'kind', enum: REMINDER_KINDS })
  @ApiParam({ name: 'channel', enum: REMINDER_CHANNELS })
  @ApiBody({ type: SetReminderDto })
  @ApiOkResponse({ type: ReminderSettingsResponseDto })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async setReminder(
    @CurrentUser() userId: string,
    @Param('kind', ParseReminderKindPipe) kind: ReminderKind,
    @Param('channel', ParseReminderChannelPipe) channel: ReminderChannel,
    @Body() dto: SetReminderDto,
  ): Promise<ReminderSettingsResponseDto> {
    return { settings: await this.consent.set(userId, kind, channel, dto.enabled) }
  }
}
