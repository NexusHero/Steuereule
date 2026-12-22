import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common'
import { ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse, ApiUnprocessableEntityResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { YearPreviewDto, AssumptionsDto } from './dto/year-preview.dto.js'
import { YearPreviewService } from './year-preview.service.js'

/** The preview of the running tax year (ADR-0129). */
@ApiTags('vorschau')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class YearPreviewController {
  constructor(@Inject(YearPreviewService) private readonly service: YearPreviewService) {}

  @Get(':jahr/vorschau/annahmen')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number })
  @ApiOkResponse({ type: AssumptionsDto })
  assumptions(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number) {
    return this.service.assumptions(userId,year)
  }

  @Get(':jahr/vorschau')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2026 })
  @ApiOkResponse({ type: YearPreviewDto, description: 'The estimate of the running year as of today, with the previous year standing in where the running year is empty, and what still lowers the tax until 31 December.' })
  @ApiUnprocessableEntityResponse({ description: '`PREVIEW_ONLY_RUNNING_YEAR`: the year is not the running tax year.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  get(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<YearPreviewDto> {
    return this.service.readForUser(userId, year)
  }
}
