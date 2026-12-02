import { Inject, Injectable, Optional } from '@nestjs/common'
import { BusinessService } from '../business/business.service.js'
import type { BookProjection } from '../business/business-summary.service.js'
import { TAX_CASE_READER, type TaxCaseReader } from '../tax-case/tax-case.reader.js'
import { TaxEstimateService, type BusinessEstimateSource, type TaxEstimateStatus } from '../tax-estimate/tax-estimate.service.js'
import type { PrepaymentEstimate } from './prepayment.service.js'

/**
 * The estimate of the year, the same calculation as the cockpit's, with the book of the self-employed
 * projected from the months that are over to twelve (ADR-0118). Only the prepayment proposal reads it.
 */
@Injectable()
export class ProjectedTaxEstimate implements PrepaymentEstimate {
  constructor(
    @Inject(TAX_CASE_READER) private readonly cases: TaxCaseReader,
    @Optional() @Inject(BusinessService) private readonly business?: BusinessService,
  ) {}

  estimate(userId: string, year: number, projection: BookProjection | null): Promise<TaxEstimateStatus> {
    const book = this.business
    const source: BusinessEstimateSource | undefined =
      book === undefined || projection === null ? book : { estimateInput: (user, taxYear, person) => book.estimateInput(user, taxYear, person, projection) }
    return new TaxEstimateService(this.cases, source).getState(userId, year)
  }
}
