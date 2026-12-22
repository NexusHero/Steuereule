import { EstimatePreviewDto } from './dto/estimate-preview.dto.js'
import { LinkService } from '../link/link.service.js'
import { Body, Post, HttpCode, Controller, Get, Inject, Param, UseGuards } from '@nestjs/common'
import { ApiBody, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { TaxEstimateDto } from './dto/tax-estimate.dto.js'
import { TaxEstimateService } from './tax-estimate.service.js'

@ApiTags('steuerschaetzung')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class TaxEstimateController {
  constructor(@Inject(TaxEstimateService) private readonly service: TaxEstimateService, @Inject(LinkService) private readonly link: LinkService) {}

  @Post(':jahr/steuerschaetzung/vorschau')
  @HttpCode(200)
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiBody({ type: EstimatePreviewDto })
  @ApiOkResponse({ type: TaxEstimateDto })
  async preview(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number, @Body() draft: EstimatePreviewDto): Promise<TaxEstimateDto> {
    const owner = await this.link.dataUser(userId, year, draft.person)
    return this.service.preview(userId, year, owner, draft)
  }

  @Get(':jahr/steuerschaetzung')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: TaxEstimateDto })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  async get(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<TaxEstimateDto> {
    return this.service.readForUser(userId, year)
  }
}
