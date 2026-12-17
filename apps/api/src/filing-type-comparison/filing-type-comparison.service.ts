import { Inject, Injectable, Optional } from '@nestjs/common'
import { InvalidInputError } from '../common/domain-error.js'
import {
  certificateInCents,
  employeeIncomeCents,
  filingTypeComparisonInCents,
  type Cents,
  type ChurchTaxFactor,
  type FilingTypeComparison as Vergleich,
} from '@steuereule/core'
import { TAX_CASE_READER, type TaxCaseReader } from '../tax-case/tax-case.reader.js'
import { TAX_YEAR_REPOSITORY, type TaxYearRepository } from '../tax-year/tax-year.repository.js'
import type { UncertaintyDto } from '../common/dto/uncertainty.dto.js'
import type { FilingTypeComparisonDto, ComparisonSourceDto } from './dto/filing-type-comparison-response.dto.js'
import { incomeAnswers, recordedProgressionClause } from '../interview/answers.js'
import { AuditService } from '../audit/audit.service.js'
import { appendReadAudit } from '../common/read-audit.js'

function toDto(comparison: Vergleich<Cents>): FilingTypeComparisonDto {
  const uncertainty: UncertaintyDto =
    comparison.uncertainty.kind === 'bestimmt'
      ? { kind: 'bestimmt', upperLimit: comparison.uncertainty.upperLimit }
      : { kind: 'unbestimmt', reason: comparison.uncertainty.reason }
  const provenance: ComparisonSourceDto = {
    zveA: comparison.provenance.zveA,
    zveB: comparison.provenance.zveB,
    components: [...comparison.provenance.components],
  }
  switch (comparison.statement) {
    case 'eindeutig':
      return {
        kind: 'eindeutig',
        recommendation: comparison.recommendation,
        single: comparison.single,
        joint: comparison.joint,
        delta: comparison.delta,
        uncertainty,
        provenance,
      }
    case 'zu-knapp':
      return { kind: 'zu-knapp', single: comparison.single, joint: comparison.joint, delta: comparison.delta, uncertainty, provenance }
    case 'unbestimmt':
      return { kind: 'unbestimmt', single: comparison.single, joint: comparison.joint, delta: comparison.delta, uncertainty, provenance }
  }
}

/** Application logic: userId+steuerjahr-scoped read, then the deterministic Veranlagungsartenvergleich → wire mapping. */
@Injectable()
export class AssessmentComparisonService {
  constructor(
    @Inject(TAX_YEAR_REPOSITORY) private readonly taxYearRepository: TaxYearRepository,
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    @Optional() @Inject(AuditService) private readonly audit?: AuditService,
  ) {}

  async getComparison(
    userId: string,
    taxYear: number,
    married: boolean,
    zveB: Cents | undefined,
    churchTaxFactor: ChurchTaxFactor,
  ): Promise<FilingTypeComparisonDto | null> {
    const record = await this.taxYearRepository.findByUserAndYear(userId, taxYear)
    if (!record) return null

    const { wageTaxCertificate: lstbRecord, interviewRows } = await this.cases.read(userId, taxYear, ['wageTaxCertificate', 'interviewRows'])

    await appendReadAudit(this.audit, userId, 'veranlagungsvergleich')
    if (!married) {
      return { kind: 'nicht-anwendbar', reason: 'nicht-verheiratet' }
    }
    const { answers, sideGross, values } = incomeAnswers(interviewRows)
    const facts = employeeIncomeCents(certificateInCents(lstbRecord), answers, sideGross)
    if (facts.einnahmen === 0) {
      return { kind: 'nicht-anwendbar', reason: 'keine-einnahmen' }
    }
    if (zveB === undefined) {
      throw new InvalidInputError('ZVE_B_REQUIRED', 'zveB is required to run the Veranlagungsartenvergleich.')
    }

    const comparison = filingTypeComparisonInCents({
      zveA: facts.einnahmen,
      zveB,
      year: taxYear,
      progressionClause: recordedProgressionClause(values),
      churchTaxFactor,
    })
    return toDto(comparison)
  }
}
