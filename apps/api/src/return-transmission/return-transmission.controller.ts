import { Controller, Get, HttpCode, Inject, Param, Post, Res, UseGuards } from '@nestjs/common'
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiPaymentRequiredResponse,
  ApiProduces,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger'
import type { FastifyReply } from 'fastify'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { RequiresStepUp } from '../auth/requires-step-up.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { AccountThrottle, ERIC_THROTTLE } from '../rate-limit/rate-limit.js'
import { TransmissionCheckDto, TransmissionResultDto, TransmissionStateDto } from './dto/return-transmission.dto.js'
import { ReturnTransmissionService } from './return-transmission.service.js'

const UNAVAILABLE = 'The electronic filing is not set up on this deployment (ADR-0127).'
const GUEST = 'Guest session — this endpoint requires a signed-in account.'

/** The electronic filing of the income tax return (ADR-0127), beside the printout of ADR-0050. */
@ApiTags('uebermittlung')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class ReturnTransmissionController {
  constructor(@Inject(ReturnTransmissionService) private readonly service: ReturnTransmissionService) {}

  @Get(':jahr/uebermittlung')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: TransmissionStateDto, description: 'Whether the electronic way is offered, and the year’s transmission once it is sent.' })
  @ApiUnauthorizedResponse({ description: GUEST })
  state(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<TransmissionStateDto> {
    return this.service.state(userId, year)
  }

  @Post(':jahr/uebermittlung/pruefung')
  @HttpCode(200)
  @RequiresAccount()
  @AccountThrottle(ERIC_THROTTLE)
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: TransmissionCheckDto, description: 'The official plausibility check of the filled return. Free, as the printout check is; nothing is sent.' })
  @ApiNotFoundResponse({ description: 'No measured templates exist for this tax year.' })
  @ApiServiceUnavailableResponse({ description: UNAVAILABLE })
  @ApiTooManyRequestsResponse({ description: 'Too many checks for this account.' })
  @ApiUnauthorizedResponse({ description: GUEST })
  check(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<TransmissionCheckDto> {
    return this.service.check(userId, year)
  }

  @Get(':jahr/uebermittlung/vorschau')
  @RequiresStepUp('exports-account')
  @RequiresAccount()
  @AccountThrottle(ERIC_THROTTLE)
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The return as the tax administration would receive it, as a PDF. Nothing is sent.' })
  @ApiPaymentRequiredResponse({ description: 'The tax year is not unlocked (ADR-0050): the preview holds the whole return, as the printout does.' })
  @ApiUnprocessableEntityResponse({ description: '`RETURN_INCOMPLETE` with `details.missing`, or `RETURN_REFUSED` with the messages of the official check.' })
  @ApiServiceUnavailableResponse({ description: UNAVAILABLE })
  @ApiTooManyRequestsResponse({ description: 'Too many previews for this account.' })
  @ApiUnauthorizedResponse({ description: GUEST })
  async preview(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const pdf = await this.service.preview(userId, year)
    reply.header('Content-Disposition', `attachment; filename="steuererklaerung-${year}-elster-vorschau.pdf"`)
    reply.type('application/pdf')
    return Buffer.from(pdf)
  }

  @Post(':jahr/uebermittlung')
  @HttpCode(200)
  @RequiresStepUp('exports-account')
  @RequiresAccount()
  @AccountThrottle(ERIC_THROTTLE)
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: TransmissionResultDto, description: 'Sends the year’s return to the tax administration, once.' })
  @ApiPaymentRequiredResponse({ description: 'The tax year is not unlocked (ADR-0050).' })
  @ApiUnprocessableEntityResponse({ description: '`RETURN_INCOMPLETE` with `details.missing`.' })
  @ApiConflictResponse({ description: '`RETURN_ALREADY_SENT`: the year is filed; `TRANSMISSION_OUTCOME_OPEN`: a send is running or its outcome is unknown.' })
  @ApiServiceUnavailableResponse({ description: UNAVAILABLE })
  @ApiTooManyRequestsResponse({ description: 'Too many sends for this account.' })
  @ApiUnauthorizedResponse({ description: GUEST })
  send(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<TransmissionResultDto> {
    return this.service.send(userId, year)
  }

  @Get(':jahr/uebermittlung/protokoll')
  @RequiresStepUp('exports-account')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The transmission protocol of the sent year: the proof of filing.' })
  @ApiNotFoundResponse({ description: 'The year is not sent.' })
  @ApiServiceUnavailableResponse({ description: UNAVAILABLE })
  @ApiUnauthorizedResponse({ description: GUEST })
  async protocol(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number, @Res({ passthrough: true }) reply: FastifyReply): Promise<Buffer> {
    const pdf = await this.service.protocol(userId, year)
    reply.header('Content-Disposition', `attachment; filename="steuererklaerung-${year}-uebertragungsprotokoll.pdf"`)
    reply.type('application/pdf')
    return Buffer.from(pdf)
  }
}
