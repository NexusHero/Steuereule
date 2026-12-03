import { describe, expect, it } from 'vitest'
import { SUPPORTED_TAX_YEARS } from '../../math/tarif'
import { CONSUMER_PRICE_INDEX } from './consumer-price-index.data'
import { WORK_EXPENSE_AVERAGES } from './work-expense-averages.data'

const newestTaxYear = Math.max(...SUPPORTED_TAX_YEARS)

// A tax year added to the app without updating the tables would compare with stale prices or statistics (ADR-0120).
describe('the reference tables of the insights keep up with the tax years', () => {
  it('the price index holds a final year at most one year before the newest tax year', () => {
    expect(CONSUMER_PRICE_INDEX.finalThroughYear).toBeGreaterThanOrEqual(newestTaxYear - 1)
  })

  it('the income tax statistics are at most four years behind the newest tax year (Destatis publishes after about 3.5 years)', () => {
    expect(WORK_EXPENSE_AVERAGES.dataYear).toBeGreaterThanOrEqual(newestTaxYear - 4)
  })
})

describe('the tables as published', () => {
  it('the price index matches the published rates of change (2022: +6.9 %, 2025: +2.2 %)', () => {
    const rate = (year: number) => Math.round((CONSUMER_PRICE_INDEX.index[year]! / CONSUMER_PRICE_INDEX.index[year - 1]! - 1) * 1000) / 10
    expect([rate(2022), rate(2025)]).toEqual([6.9, 2.2])
  })

  it('the work-expense classes cover every gross wage without a gap and end open', () => {
    const { classes } = WORK_EXPENSE_AVERAGES
    classes.slice(1).forEach((c, i) => expect(c.lowerBoundEur).toBe(classes[i]!.upperBoundEur))
    expect(classes.at(-1)!.upperBoundEur).toBeNull()
  })

  it('derives the averages from the published sums (class 30 000 – 32 500 €: 1 765 €, 1 000 000 € or more: 8 824 €)', () => {
    const at = (lower: number) => WORK_EXPENSE_AVERAGES.classes.find((c) => c.lowerBoundEur === lower)!.averageWorkExpensesEur
    expect([at(30_000), at(1_000_000)]).toEqual([1_765, 8_824])
  })
})
