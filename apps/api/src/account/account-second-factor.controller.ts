import { Controller, Get, Inject, UseGuards } from '@nestjs/common'
import { ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { BETTER_AUTH_BUNDLE, type BetterAuthBundle } from '../auth/auth.tokens.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { AllowWithoutSecondFactor, secondFactorStatus } from '../auth/second-factor-policy.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { SecondFactorStatusDto } from './dto/second-factor-status.dto.js'

/** ADR-0117: the one read an account without a second factor may make besides deleting itself. */
@ApiTags('account')
@Controller('v1/account')
@UseGuards(UserContextGuard)
export class AccountSecondFactorController {
  constructor(@Inject(BETTER_AUTH_BUNDLE) private readonly betterAuth: BetterAuthBundle) {}

  @Get('second-factor')
  @AllowWithoutSecondFactor()
  @RequiresAccount()
  @ApiOkResponse({ type: SecondFactorStatusDto, description: 'Whether the account must have a second factor and whether it has one.' })
  @ApiForbiddenResponse({ description: 'A guest: there is no account.' })
  async status(@CurrentUser() userId: string): Promise<SecondFactorStatusDto> {
    return secondFactorStatus(this.betterAuth, userId)
  }
}
