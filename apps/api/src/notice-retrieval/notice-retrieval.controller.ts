import { Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common'
import { ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse, ApiUnprocessableEntityResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { AccountThrottle, ERIC_THROTTLE } from '../rate-limit/rate-limit.js'
import { NoticeRetrievalResultDto, NoticeRetrievalStateDto } from './dto/notice-retrieval.dto.js'
import { NoticeRetrievalService } from './notice-retrieval.service.js'

const GUEST = 'Guest session — this endpoint requires a signed-in account.'

/** The electronic retrieval of the Steuerbescheid (ADR-0128), beside typing and scanning it. */
@ApiTags('bescheid')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class NoticeRetrievalController {
  constructor(@Inject(NoticeRetrievalService) private readonly service: NoticeRetrievalService) {}

  @Get(':jahr/bescheid/abholung')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: NoticeRetrievalStateDto, description: 'Whether the retrieval is offered on this deployment.' })
  @ApiUnauthorizedResponse({ description: GUEST })
  state(): NoticeRetrievalStateDto {
    return { available: this.service.available }
  }

  @Post(':jahr/bescheid/abholung')
  @HttpCode(200)
  @RequiresAccount()
  @AccountThrottle(ERIC_THROTTLE)
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: NoticeRetrievalResultDto, description: 'Retrieves the Bescheid of the year and fills what is open in the Bescheid the app keeps; an entered value stays and gets the retrieved one as a proposal.' })
  @ApiUnprocessableEntityResponse({ description: '`TAX_ID_MISSING`: the profile has no tax ID to ask with.' })
  @ApiNotFoundResponse({ description: '`NOTICE_RETRIEVAL_UNAVAILABLE`: the retrieval is not set up on this deployment (ADR-0128).' })
  @ApiTooManyRequestsResponse({ description: 'Too many retrievals for this account.' })
  @ApiUnauthorizedResponse({ description: GUEST })
  retrieve(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<NoticeRetrievalResultDto> {
    return this.service.retrieve(userId, year)
  }
}
