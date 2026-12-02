import { Controller, Delete, Get, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common'
import { ApiConflictResponse, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { WageTaxAllowanceDto } from './dto/wage-tax-allowance.dto.js'
import { WageTaxAllowanceService } from './wage-tax-allowance.service.js'

const YEAR_PARAM = {
  name: 'jahr',
  type: Number,
  example: 2026,
  description: 'The tax year of the cockpit. Until 30 November the Freibetrag is for this year, from 1 December for the next.',
} as const

@ApiTags('lohnsteuer-freibetrag')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class WageTaxAllowanceController {
  constructor(@Inject(WageTaxAllowanceService) private readonly service: WageTaxAllowanceService) {}

  @Get(':jahr/lohnsteuer-freibetrag')
  @RequiresAccount()
  @ApiParam(YEAR_PARAM)
  @ApiOkResponse({ type: WageTaxAllowanceDto, description: 'The Freibetrag of § 39a EStG the year before supports, and the application recorded.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  get(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<WageTaxAllowanceDto> {
    return this.service.get(userId, year)
  }

  @Put(':jahr/lohnsteuer-freibetrag')
  @HttpCode(200)
  @RequiresAccount()
  @ApiParam(YEAR_PARAM)
  @ApiOkResponse({ type: WageTaxAllowanceDto, description: 'The user applied for the suggested Freibetrag; the app remembers its years and the duty to file.' })
  @ApiConflictResponse({ description: 'NO_WAGE_TAX_ALLOWANCE: there is no Freibetrag to apply for.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  record(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<WageTaxAllowanceDto> {
    return this.service.record(userId, year)
  }

  @Delete(':jahr/lohnsteuer-freibetrag')
  @HttpCode(200)
  @RequiresAccount()
  @ApiParam(YEAR_PARAM)
  @ApiOkResponse({ type: WageTaxAllowanceDto, description: 'The recorded application is forgotten.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  remove(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<WageTaxAllowanceDto> {
    return this.service.remove(userId, year)
  }
}
