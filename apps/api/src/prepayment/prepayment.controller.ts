import { Body, Controller, Get, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common'
import { ApiBody, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { UserWrite } from '../common/user-write.decorator.js'
import { PutPrepaymentNoticeDto, PrepaymentStateDto } from './dto/prepayment.dto.js'
import { PrepaymentService, type PrepaymentState } from './prepayment.service.js'

const toDto = (state: PrepaymentState): PrepaymentStateDto => state as unknown as PrepaymentStateDto

@ApiTags('vorauszahlungen')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class PrepaymentController {
  constructor(@Inject(PrepaymentService) private readonly prepayments: PrepaymentService) {}

  @Get(':jahr/vorauszahlungen')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2026, description: 'The year the prepayments are for.' })
  @ApiOkResponse({ type: PrepaymentStateDto, description: 'The notice on prepayments, the next due date and the proposal to adjust them (§ 37 Abs. 3 EStG).' })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  async get(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<PrepaymentStateDto> {
    return toDto(await this.prepayments.read(userId, year))
  }

  @Put(':jahr/vorauszahlungen')
  @HttpCode(200)
  // The owl can draft the notice from an upload: what the user types here wins over its markings (ADR-0052 §7).
  @UserWrite('vorauszahlung')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2026, description: 'The year the prepayments are for.' })
  @ApiBody({ type: PutPrepaymentNoticeDto })
  @ApiOkResponse({ type: PrepaymentStateDto, description: 'The stored notice and the proposal over it.' })
  @ApiUnauthorizedResponse({ description: 'Guest session — this endpoint requires a signed-in account.' })
  async put(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number, @Body() dto: PutPrepaymentNoticeDto): Promise<PrepaymentStateDto> {
    const [march, june, september, december] = dto.amountsEur
    return toDto(await this.prepayments.save(userId, year, { noticeDate: dto.noticeDate ?? null, amountsEur: [march ?? null, june ?? null, september ?? null, december ?? null] }, dto.replacePaidEur ?? undefined))
  }
}
