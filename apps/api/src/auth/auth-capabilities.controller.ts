import { clearSessionCookies } from './clear-session-cookies.js'
import { Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common'
import type { FastifyReply } from 'fastify'
import { PublicRoute } from './public-route.js'
import { UserContextGuard, SESSION_ID_REQUEST_KEY, type RequestWithUserId } from './user-context.guard.js'
import { ConflictError } from '../common/domain-error.js'
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { BETTER_AUTH_BUNDLE } from './auth.tokens.js'
import type { BetterAuthBundle } from './better-auth.js'
import { AuthCapabilitiesDto } from './dto/auth-capabilities.dto.js'

/** Tells the client which sign-in methods are actually configured. */
@ApiTags('auth')
@Controller('v1/auth')
export class AuthCapabilitiesController {
  constructor(@Inject(BETTER_AUTH_BUNDLE) private readonly bundle: BetterAuthBundle) {}

  /** Explicit entry from the login screen. Never discard a live session, replay a write or read return data. */
  @UseGuards(UserContextGuard)
  @PublicRoute()
  @Post('guest-entry')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'A guest may now open the basis interview.' })
  prepareGuest(@Req() request: RequestWithUserId, @Res({ passthrough: true }) reply: FastifyReply): void {
    if (request[SESSION_ID_REQUEST_KEY] || request.headers.authorization) {
      throw new ConflictError('SESSION_ACTIVE', 'Bitte melde dich vor dem Gastzugang ab.')
    }
    const name = this.bundle.sessionCookieName
    if (request.cookies?.[name]) clearSessionCookies(reply, this.bundle, request.cookies)
  }

  @Get('capabilities')
  @ApiOkResponse({
    description:
      'What this deployment can authenticate with. `socialProviders` is empty when none are configured; clients must then not offer social sign-in.',
    type: AuthCapabilitiesDto,
  })
  getCapabilities(): AuthCapabilitiesDto {
    return { socialProviders: [...this.bundle.enabledSocialProviders] }
  }
}
