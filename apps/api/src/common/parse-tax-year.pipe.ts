import { Injectable, type PipeTransform } from '@nestjs/common'
import { InvalidInputError } from './domain-error.js'
import { MIN_TAX_YEAR, maxTaxYear as maxTaxYearAt } from './tax-year.js'

/** `ParseIntPipe` alone only proves "parses as an integer" — it never validates against the actual storage type. */
@Injectable()
export class ParseTaxYearPipe implements PipeTransform<unknown, number> {
  transform(value: unknown): number {
    const parsed = Number(value)
    const maxTaxYear = maxTaxYearAt()

    if (!Number.isInteger(parsed)) {
      throw new InvalidInputError('TAX_YEAR_INVALID', 'jahr must be a plain integer tax year (e.g. 2026)')
    }
    if (parsed < MIN_TAX_YEAR || parsed > maxTaxYear) {
      throw new InvalidInputError('TAX_YEAR_INVALID', `jahr must be between ${MIN_TAX_YEAR} and ${maxTaxYear}, got ${parsed}`)
    }

    return parsed
  }
}
