import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common'
import { ApiOkResponse, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger'
import { asCents, exactCentsFromText, type Cents, type ChurchTaxFactor } from '@steuereule/core'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { RequiresAccount } from '../auth/requires-account.guard.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { InvalidInputError } from '../common/domain-error.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { TaxClassComparisonDto } from './dto/tax-class-comparison.dto.js'
import { TaxClassComparisonService } from './tax-class-comparison.service.js'

const CHURCH_TAX_FACTORS: readonly ChurchTaxFactor[] = [0, 0.08, 0.09]
/** A wage above this is a typo, not a wage the calculator should run on. */
const MAX_ANNUAL_GROSS = 10_000_000

function parseGross(raw: unknown, name: string): Cents | undefined {
  if (raw === undefined || raw === '') return undefined
  try {
    if (typeof raw !== 'string' && typeof raw !== 'number') throw new RangeError()
    // The interceptor already validated and decoded tagged cent query parameters.
    const amount = typeof raw === 'number' ? asCents(raw) : exactCentsFromText(raw)
    if (amount < 0 || amount > MAX_ANNUAL_GROSS * 100) throw new RangeError()
    return amount
  } catch {
    throw new InvalidInputError('QUERY_PARAMETER_INVALID', `${name} must be an annual gross wage in euros, at most two decimals`)
  }
}

function parseChurchTax(raw: unknown, name: string): ChurchTaxFactor | undefined {
  if (raw === undefined || raw === '') return undefined
  const parsed = Number(raw)
  if (!CHURCH_TAX_FACTORS.includes(parsed as ChurchTaxFactor)) throw new InvalidInputError('QUERY_PARAMETER_INVALID', `${name} must be one of 0, 0.08, 0.09`)
  return parsed as ChurchTaxFactor
}

@ApiTags('steuerklassenvergleich')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class TaxClassComparisonController {
  constructor(@Inject(TaxClassComparisonService) private readonly service: TaxClassComparisonService) {}

  @Get(':jahr/steuerklassenvergleich')
  // The spouse's wage comes through the coupling of an account; a guest has neither (ADR-0045).
  @RequiresAccount()
  @ApiParam({ name: 'jahr', type: Number, example: 2026, description: 'The tax year; a comparison exists for the years with an official BMF wage tax pseudocode.' })
  @ApiQuery({ name: 'bruttoA', required: false, type: Number, example: 60000, description: 'The caller’s annual gross wage; absent → the own Lohnsteuerbescheinigung.' })
  @ApiQuery({ name: 'bruttoB', required: false, type: Number, example: 25000, description: 'The spouse’s annual gross wage; absent → the spouse’s certificate through the coupling, only with the spouse’s consent for the year.' })
  @ApiQuery({ name: 'kirchensteuerA', required: false, type: Number, example: 0, description: 'Church tax rate of the caller (0, 0.08, 0.09); default 0.' })
  @ApiQuery({ name: 'kirchensteuerB', required: false, type: Number, example: 0, description: 'Church tax rate of the spouse (0, 0.08, 0.09); default 0.' })
  @ApiOkResponse({
    type: TaxClassComparisonDto,
    description: 'III/V, V/III, IV/IV and IV/IV with factor for the couple (§ 38b, § 39f EStG): net per month and partner, withholding and settlement per variant against one annual tax.',
  })
  getComparison(
    @CurrentUser() userId: string,
    @Param('jahr', ParseTaxYearPipe) year: number,
    @Query('bruttoA') grossARaw: unknown,
    @Query('bruttoB') grossBRaw: unknown,
    @Query('kirchensteuerA') churchARaw: unknown,
    @Query('kirchensteuerB') churchBRaw: unknown,
  ): Promise<TaxClassComparisonDto> {
    const grossA = parseGross(grossARaw, 'bruttoA')
    const grossB = parseGross(grossBRaw, 'bruttoB')
    const churchTaxA = parseChurchTax(churchARaw, 'kirchensteuerA')
    const churchTaxB = parseChurchTax(churchBRaw, 'kirchensteuerB')
    return this.service.getComparison(userId, year, {
      ...(grossA === undefined ? {} : { grossA }),
      ...(grossB === undefined ? {} : { grossB }),
      ...(churchTaxA === undefined ? {} : { churchTaxA }),
      ...(churchTaxB === undefined ? {} : { churchTaxB }),
    }) as Promise<TaxClassComparisonDto>
  }
}
