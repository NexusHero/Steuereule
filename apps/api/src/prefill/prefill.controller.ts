import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, UseGuards } from '@nestjs/common'
import { ApiBody, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { ForbidAssistant } from '../auth/forbid-assistant.guard.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { RequiresVerifiedEmail } from '../auth/requires-verified-email.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { Destructive } from '../common/destructive.decorator.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { AccountThrottle, ERIC_THROTTLE } from '../rate-limit/rate-limit.js'
import {
  EndPrefillResponseDto,
  EnterPrefillCodeDto,
  EnterPrefillCodeResponseDto,
  PrefillStateDto,
  PrefillYearResponseDto,
} from './dto/prefill.dto.js'
import { PrefillService, type PrefillState, type YearReports } from './prefill.service.js'

function stateDto(state: PrefillState): PrefillStateDto {
  return {
    verfuegbar: state.available,
    status: state.status,
    beantragtAm: state.requestedOn,
    briefErwartetAm: state.letterExpectedOn,
    letzterAbrufAm: state.lastRetrievedAt?.toISOString() ?? null,
  }
}

function yearDto({ reports, plan, deviations }: YearReports): PrefillYearResponseDto {
  return {
    meldungen: reports.map((report) => {
      const notTakenOver = plan.notTakenOver.find((n) => n.reportId === report.id)
      return {
        id: report.id,
        art: report.kind,
        absender: report.sender,
        gemeldetAm: report.reportedOn,
        version: report.version,
        felder: plan.values.filter((v) => v.reportId === report.id).map((v) => ({ key: v.key, wert: v.reportedCent ?? v.value })),
        ...(notTakenOver === undefined ? {} : { nichtUebernommen: notTakenOver.reason }),
      }
    }),
    abweichungen: deviations.map((d) => ({ key: d.key, gemeldet: d.reported, eingetragen: d.entered, meldungId: d.reportId })),
  }
}

/**
 * The Belegabruf (ADR-0121): verified accounts only, and only the person themself, never an assistant acting for
 * them. Retrieved values enter the masks through the confirmation path, not as a user write.
 */
@ApiTags('belegabruf')
@Controller('v1')
@UseGuards(UserContextGuard)
export class PrefillController {
  constructor(@Inject(PrefillService) private readonly service: PrefillService) {}

  @Get('belegabruf')
  @RequiresAccount()
  @ApiOkResponse({ type: PrefillStateDto })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async getState(@CurrentUser() userId: string): Promise<PrefillStateDto> {
    return stateDto(await this.service.state(userId))
  }

  /** Files the request for the authorisation through ERiC; the code comes by post (ADR-0121 rule 5). */
  @Post('belegabruf/antrag')
  @HttpCode(200)
  @AccountThrottle(ERIC_THROTTLE)
  @RequiresAccount()
  @RequiresVerifiedEmail()
  @ForbidAssistant()
  @ApiOkResponse({ type: PrefillStateDto })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async request(@CurrentUser() userId: string): Promise<PrefillStateDto> {
    return stateDto(await this.service.request(userId))
  }

  @Put('belegabruf/code')
  @HttpCode(200)
  @AccountThrottle(ERIC_THROTTLE)
  @RequiresAccount()
  @RequiresVerifiedEmail()
  @ForbidAssistant()
  @ApiBody({ type: EnterPrefillCodeDto })
  @ApiOkResponse({ type: EnterPrefillCodeResponseDto, description: 'The code was accepted and a first retrieval compared the reports with the masks.' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async enterCode(@CurrentUser() userId: string, @Body() dto: EnterPrefillCodeDto): Promise<EnterPrefillCodeResponseDto> {
    const { state, retrieval } = await this.service.enterCode(userId, dto.code)
    return { zustand: stateDto(state), abruf: { geaenderteMeldungen: retrieval.changedReports, gefuellt: retrieval.filled, vorgeschlagen: retrieval.proposed } }
  }

  /** Ending the retrieval: the reports, the code and the authorisation go at once (ADR-0121 rule 12). */
  @Delete('belegabruf')
  @Destructive()
  @HttpCode(200)
  @AccountThrottle(ERIC_THROTTLE)
  @RequiresAccount()
  @ForbidAssistant()
  @ApiOkResponse({ type: EndPrefillResponseDto })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async end(@CurrentUser() userId: string): Promise<EndPrefillResponseDto> {
    const { revocation } = await this.service.end(userId)
    return { widerruf: revocation }
  }

  @Get('steuerjahre/:jahr/belegabruf')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2025 })
  @ApiOkResponse({ type: PrefillYearResponseDto, description: 'The reports retrieved for the year, what they fill and where a confirmed value differs.' })
  @ApiUnauthorizedResponse({ description: 'Requires account.' })
  async yearReports(@CurrentUser() userId: string, @Param('jahr', ParseTaxYearPipe) year: number): Promise<PrefillYearResponseDto> {
    return yearDto(await this.service.yearReports(userId, year))
  }
}
