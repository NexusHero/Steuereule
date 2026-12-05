import { Body, Controller, Delete, Get, HttpCode, Inject, Optional, Post, UseGuards } from '@nestjs/common'
import { ApiNoContentResponse, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { ForbidAssistant } from '../auth/forbid-assistant.guard.js'
import { PublicRoute } from '../auth/public-route.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { UnavailableError } from '../common/domain-error.js'
import { CurrentSessionId } from './current-session-id.decorator.js'
import { RegisterWebPushSubscriptionDto, UnregisterWebPushSubscriptionDto, WebPushPublicKeyDto } from './dto/web-push-subscription.dto.js'
import { WEB_PUSH_SUBSCRIPTION_REPOSITORY, type WebPushSubscriptionRepository } from './web-push-subscription.repository.js'
import { WEB_PUSH_TRANSPORT, type WebPushTransport } from './web-push-transport.js'

/** The browser's web-push subscription (ADR-0118 amendment 2026-12-04): the public key to subscribe with, then the subscription itself. */
@ApiTags('erinnerungen')
@Controller('v1/web-push-subscriptions')
@UseGuards(UserContextGuard)
export class WebPushSubscriptionsController {
  constructor(
    @Inject(WEB_PUSH_SUBSCRIPTION_REPOSITORY) private readonly subscriptions: WebPushSubscriptionRepository,
    @Optional() @Inject(WEB_PUSH_TRANSPORT) private readonly transport: WebPushTransport | null,
  ) {}

  /** Not a secret: the browser needs it before it can subscribe. `null` says the channel is off here. */
  @Get('public-key')
  @PublicRoute()
  @ApiOkResponse({ type: WebPushPublicKeyDto })
  publicKey(): WebPushPublicKeyDto {
    return { publicKey: this.transport?.publicKey ?? null }
  }

  @Post()
  @HttpCode(204)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiNoContentResponse({ description: 'The subscription is stored (or already was).' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async register(@CurrentUser() userId: string, @CurrentSessionId() sessionId: string, @Body() dto: RegisterWebPushSubscriptionDto): Promise<void> {
    if (!this.transport) throw new UnavailableError('WEB_PUSH_NOT_CONFIGURED', 'Web push is not configured in this environment.')
    await this.subscriptions.register(userId, sessionId, { endpoint: dto.endpoint, p256dh: dto.keys.p256dh, auth: dto.keys.auth }, new Date())
  }

  @Delete()
  @HttpCode(204)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiNoContentResponse({ description: 'The subscription is removed (also when it was not stored).' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async unregister(@CurrentUser() userId: string, @Body() dto: UnregisterWebPushSubscriptionDto): Promise<void> {
    await this.subscriptions.remove(userId, dto.endpoint)
  }
}
