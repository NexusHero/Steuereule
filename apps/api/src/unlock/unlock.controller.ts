import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Post, Req, UseGuards, type RawBodyRequest } from '@nestjs/common'
import { Throttle, ThrottlerGuard } from '@nestjs/throttler'
import {
  ApiExcludeEndpoint,
  ApiConflictResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger'
import type { FastifyRequest } from 'fastify'
import { CHECKOUT_THROTTLE, accountKeyedTracker } from '../rate-limit/rate-limit.js'
import { ForbidAssistant } from '../auth/forbid-assistant.guard.js'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { StoreIntentDto, StoreIntentResponseDto, StorePurchaseDto, StorePurchaseResponseDto } from './dto/store.dto.js'
import { UnlockStatusDto } from './dto/unlock.dto.js'
import { StorePurchaseService } from './store-purchase.service.js'
import { UnlockService } from './unlock.service.js'

@ApiTags('freischaltung')
@Controller()
export class UnlockController {
  constructor(
    @Inject(UnlockService) private readonly service: UnlockService,
    @Inject(StorePurchaseService) private readonly store: StorePurchaseService,
  ) {}

  @Get('v1/steuerjahre/:jahr/freischaltung')
  @RequiresAccount()
  @UseGuards(UserContextGuard)
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: UnlockStatusDto })
  @ApiUnauthorizedResponse({ description: 'Guest session — paying requires a signed-in account.' })
  async status(
    @CurrentUser() userId: string,
    @Param('jahr', ParseTaxYearPipe) year: number,
  ): Promise<UnlockStatusDto> {
    const [status, tier, filingPath] = await Promise.all([this.service.status(userId, year), this.service.requiredTier(userId, year), this.service.filingPath(userId, year)])
    if (status !== 'offen') return { status, tier, filingPath }
    return { status, tier, filingPath, price: await this.service.price(userId, year) }
  }

  @Post('v1/zahlung/stripe/webhook')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async webhook(
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Headers('stripe-signature') signature: string | undefined,
  ): Promise<{ received: true }> {
    await this.service.processWebhook(request.rawBody, signature)
    return { received: true }
  }

  /** ADR-0122 rule 7: the app announces the purchase and gets the id it hands to the store as the account token. */
  @Post('v1/unlock/store-intent')
  @HttpCode(200)
  @RequiresAccount()
  @ForbidAssistant()
  @Throttle({ default: { ...CHECKOUT_THROTTLE, getTracker: accountKeyedTracker } })
  // The user is established first: the throttle counts per account.
  @UseGuards(UserContextGuard, ThrottlerGuard)
  @ApiOkResponse({ type: StoreIntentResponseDto })
  @ApiConflictResponse({ description: '`ALREADY_PAID`: the year is unlocked already; `STORE_TIER_MISMATCH`: the year needs the other tier.' })
  @ApiServiceUnavailableResponse({ description: 'In-app purchase is not configured on this environment.' })
  @ApiTooManyRequestsResponse({ description: 'Too many purchase starts for this account.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — paying requires a signed-in account.' })
  storeIntent(@CurrentUser() userId: string, @Body() dto: StoreIntentDto): Promise<StoreIntentResponseDto> {
    return this.store.startIntent(userId, dto.taxYear, dto.tier)
  }

  /** ADR-0122 rules 7-8: the store's proof, verified by the server, sets the same unlock as a paid Stripe session. */
  @Post('v1/unlock/store-purchase')
  @HttpCode(200)
  @RequiresAccount()
  @ForbidAssistant()
  @Throttle({ default: { ...CHECKOUT_THROTTLE, getTracker: accountKeyedTracker } })
  // The user is established first: the throttle counts per account.
  @UseGuards(UserContextGuard, ThrottlerGuard)
  @ApiOkResponse({ type: StorePurchaseResponseDto })
  @ApiUnprocessableEntityResponse({ description: '`STORE_PURCHASE_INVALID`: the store does not confirm the purchase; `STORE_PURCHASE_REVOKED`; `STORE_TEST_PURCHASE_REFUSED`.' })
  @ApiConflictResponse({ description: '`STORE_TRANSACTION_BOUND`: the transaction belongs to another unlock.' })
  @ApiServiceUnavailableResponse({ description: 'The store is not configured or could not be asked; the app tries again.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — paying requires a signed-in account.' })
  storePurchase(@CurrentUser() userId: string, @Body() dto: StorePurchaseDto): Promise<StorePurchaseResponseDto> {
    return this.store.purchase(userId, dto.platform, dto.intentId, dto.transaction)
  }

  /** App Store Server Notifications V2: the signed payload is the authentication. A refund or revoke withdraws the unlock. */
  @Post('v1/zahlung/apple/notifications')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async appleNotifications(@Req() request: RawBodyRequest<FastifyRequest>, @Headers('authorization') authorization: string | undefined): Promise<{ received: true }> {
    // Apple's signed payload is the proof; the header is read only so a test double can model a signature.
    await this.store.processNotification('ios', request.rawBody, authorization)
    return { received: true }
  }

  /** Google Play real-time developer notifications over a Pub/Sub push; its OIDC token is the authentication. */
  @Post('v1/zahlung/google/notifications')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async googleNotifications(@Req() request: RawBodyRequest<FastifyRequest>, @Headers('authorization') authorization: string | undefined): Promise<{ received: true }> {
    await this.store.processNotification('android', request.rawBody, authorization)
    return { received: true }
  }
}
