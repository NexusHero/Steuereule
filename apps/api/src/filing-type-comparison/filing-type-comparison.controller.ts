import { Controller, Get, Inject, Param, Query, UseGuards } from '@nestjs/common'
import { InvalidInputError } from '../common/domain-error.js'
import { ApiExtraModels, ApiOkResponse, ApiParam, ApiQuery, ApiTags, getSchemaPath } from '@nestjs/swagger'
import { asCents, exactCentsFromText, type Cents, type ChurchTaxFactor } from '@steuereule/core'
import { CurrentUser } from '../auth/current-user.decorator.js'
import { UserContextGuard } from '../auth/user-context.guard.js'
import { ParseTaxYearPipe } from '../common/parse-tax-year.pipe.js'
import { FilingTypeComparisonDto, ComparisonSourceDto } from './dto/filing-type-comparison-response.dto.js'
import { UncertaintyDto } from '../common/dto/uncertainty.dto.js'
import { AssessmentComparisonService } from './filing-type-comparison.service.js'

const CHURCH_TAX_FACTORS: readonly ChurchTaxFactor[] = [0, 0.08, 0.09]

function parseMarried(raw: unknown): boolean {
  if (raw === undefined) return false
  if (raw === 'true') return true
  if (raw === 'false') return false
  throw new InvalidInputError('QUERY_PARAMETER_INVALID', 'verheiratet must be "true" or "false"')
}

function parseZveB(raw: unknown): Cents | undefined {
  if (raw === undefined) return undefined
  try {
    if (typeof raw !== 'string' && typeof raw !== 'number') throw new RangeError()
    // The negotiated query has already passed the whole-euro step check. Legacy queries carry euros.
    const amount = typeof raw === 'number' ? asCents(raw) : exactCentsFromText(raw)
    if (amount < 0) throw new RangeError()
    return amount
  } catch {
    throw new InvalidInputError('QUERY_PARAMETER_INVALID', 'zveB must be a non-negative euro amount.')
  }
}

function parseChurchTaxFactor(raw: unknown): ChurchTaxFactor {
  if (raw === undefined) return 0
  const parsed = Number(raw)
  if (!CHURCH_TAX_FACTORS.includes(parsed as ChurchTaxFactor)) {
    throw new InvalidInputError('QUERY_PARAMETER_INVALID', 'kirchensteuerFaktor must be one of 0, 0.08, 0.09')
  }
  return parsed as ChurchTaxFactor
}

@ApiTags('veranlagungsartenvergleich')
@Controller('v1/steuerjahre')
@UseGuards(UserContextGuard)
export class FilingTypeComparisonController {
  constructor(@Inject(AssessmentComparisonService) private readonly service: AssessmentComparisonService) {}

  @Get(':jahr/veranlagungsartenvergleich')
  @ApiParam({
    name: 'jahr',
    type: Number,
    example: 2026,
    description: 'The tax year (Steuerjahr) to compare — validated to a sensible window (2000..currentYear+1), never just "parses as a number".',
  })
  @ApiQuery({
    name: 'verheiratet',
    required: false,
    type: Boolean,
    example: true,
    description:
      'The married flag (ADR-0034 gate: only a married couple can choose Einzel- vs. Zusammenveranlagung). M1 does not persist it yet (the Segment-2 `partner` question is declared but not admitted server-side), so it is an explicit input.',
  })
  @ApiQuery({
    name: 'zveB',
    required: false,
    type: Number,
    example: 40000,
    description:
      'The partner zvE-basis (whole euros). M1 does not yet collect the partner’s income, so it is an explicit input, never a fabricated zero. Required once the comparison applies (married + income recorded).',
  })
  @ApiQuery({
    name: 'kirchensteuerFaktor',
    required: false,
    type: Number,
    example: 0,
    description: '§51a EStG Kirchensteuer factor (0, 0.08, 0.09). Defaults to 0 — M1 collects none.',
  })
  @ApiExtraModels(FilingTypeComparisonDto, UncertaintyDto, ComparisonSourceDto)
  @ApiOkResponse({
    description:
      'The Veranlagungsartenvergleich for the given tax year (Einzel- vs. Zusammenveranlagung, ADR-0034), or null when no tax year has been seeded yet (the honest empty state, not a 404).',
    schema: { allOf: [{ $ref: getSchemaPath(FilingTypeComparisonDto) }], nullable: true },
  })
  getComparison(
    @CurrentUser() userId: string,
    @Param('jahr', ParseTaxYearPipe) year: number,
    @Query('verheiratet') marriedRaw: unknown,
    @Query('zveB') zveBRaw: unknown,
    @Query('kirchensteuerFaktor') churchTaxFactorRaw: unknown,
  ): Promise<FilingTypeComparisonDto | null> {
    const married = parseMarried(marriedRaw)
    const zveB = parseZveB(zveBRaw)
    const churchTaxFactor = parseChurchTaxFactor(churchTaxFactorRaw)
    return this.service.getComparison(userId, year, married, zveB, churchTaxFactor)
  }
}
