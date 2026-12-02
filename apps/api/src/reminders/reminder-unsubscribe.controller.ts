import { Controller, HttpCode, Inject, Post, Query, UseGuards } from '@nestjs/common'
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger'
import { Throttle, ThrottlerGuard } from '@nestjs/throttler'
import { InvalidInputError } from '../common/domain-error.js'
import { REMINDER_UNSUBSCRIBE_THROTTLE } from '../rate-limit/rate-limit.js'
import { UnsubscribeResponseDto } from './dto/reminders.dto.js'
import { ReminderRunService } from './reminder-run.service.js'

/**
 * The one-click unsubscribe (ADR-0118 §7, RFC 8058): a POST with the token from the e-mail turns that kind off on
 * that channel, without a sign-in. A mail client posts here directly (List-Unsubscribe-Post); the web app's page
 * posts here from its one button. A GET does nothing, so a mail scanner that opens the link unsubscribes no one.
 * No guard sets an identity: the token is the authority, and the revocation runs under the `reminders` reason.
 */
@ApiTags('erinnerungen')
@Controller('v1/erinnerungen/abmelden')
export class ReminderUnsubscribeController {
  constructor(@Inject(ReminderRunService) private readonly reminders: ReminderRunService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: REMINDER_UNSUBSCRIBE_THROTTLE })
  @UseGuards(ThrottlerGuard)
  @ApiQuery({ name: 'token', type: String, description: 'The token of the link in the reminder e-mail.' })
  @ApiOkResponse({ type: UnsubscribeResponseDto, description: 'The kind whose e-mail reminder is now off.' })
  async unsubscribe(@Query('token') token: unknown): Promise<UnsubscribeResponseDto> {
    const target = typeof token === 'string' && token.length <= 512 ? await this.reminders.unsubscribe(token) : null
    if (target === null) throw new InvalidInputError('UNSUBSCRIBE_TOKEN_INVALID', 'The unsubscribe link is not valid.')
    return { kind: target.kind }
  }
}
