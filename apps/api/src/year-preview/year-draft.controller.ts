import { Body, Controller, Get, Inject, Param, Put, Query, UseGuards } from '@nestjs/common'
import { ApiBody, ApiOkResponse, ApiParam, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger'
import { IsInt, IsString, MaxLength, Min, ValidateIf } from 'class-validator'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { InvalidInputError } from '../common/domain-error.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { LinkService } from '../link/link.service.js'
import { ParsePersonPipe } from '../link/parse-person.pipe.js'
import { draftAreas, YearDraftService } from './year-draft.service.js'

export class YearDraftDto {
  @ApiProperty({ type: Number, minimum: 0 })
  @IsInt() @Min(0)
  revision!: number

  @ApiProperty({ type: String, nullable: true, description: 'Validated JSON according to area. All amounts are whole cent or rappen. Null clears the private draft.' })
  @ValidateIf((_, value) => value !== null) @IsString() @MaxLength(400000)
  payload!: string | null
}

@ApiTags('vorschau')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class YearDraftController {
  constructor(@Inject(LinkService) private readonly link: LinkService, @Inject(YearDraftService) private readonly service: YearDraftService) {}

  private async scope(user: string, taxYear: number, section: string, person: 'A' | 'B') {
    const area = draftAreas.find(value => value === section)
    if (!area || (area === 'letter' && person === 'B')) throw new InvalidInputError('DRAFT_SCOPE', 'Ungültiger Entwurfsbereich.')
    const userId = await this.link.dataUser(user, taxYear, person)
    return { userId, taxYear, area }
  }

  @Get(':jahr/entwurf/:area')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number })
  @ApiParam({ name: 'area', enum: draftAreas })
  @ApiQuery({ name: 'person', required: false, enum: ['A', 'B'] })
  @ApiOkResponse({ type: YearDraftDto })
  async get(@CurrentUser() user: string, @Param('jahr', ParseTaxYearPipe) year: number,
    @Param('area') area: string, @Query('person', ParsePersonPipe) person: 'A' | 'B') {
    return this.service.read(await this.scope(user, year, area, person))
  }

  @Put(':jahr/entwurf/:area')
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number })
  @ApiParam({ name: 'area', enum: draftAreas })
  @ApiQuery({ name: 'person', required: false, enum: ['A', 'B'] })
  @ApiBody({ type: YearDraftDto })
  @ApiOkResponse({ type: YearDraftDto })
  async put(@CurrentUser() user: string, @Param('jahr', ParseTaxYearPipe) year: number,
    @Param('area') area: string, @Query('person', ParsePersonPipe) person: 'A' | 'B', @Body() draft: YearDraftDto) {
    return this.service.save(await this.scope(user, year, area, person), draft)
  }
}
