import { describe, expect, it } from 'vitest'
import { asCents } from '../common/cents'
import { taxEstimateEmployeeCents, taxEstimateEmployee } from './tax-estimate'
import { estimateMarriedCoupleCents } from './married-estimate'

describe('Integer estimate boundaries', () => {
  const zero = asCents(0)
  it('carries one cent from gross income and each withheld amount through the single estimate', () => {
    const fixed = { year: 2025, sozialversicherung: zero, commuterAllowance: zero, otherIncomeRelatedExpenses: zero, donations: zero, selfPaidKvPv: zero }
    const result = taxEstimateEmployeeCents({ ...fixed, bruttoarbeitslohn: asCents(123401), lohnsteuer: asCents(101), soliWithheldEur: asCents(1) })
    expect(result).toMatchObject({
      kind: 'spanne', result: { from: 102, to: 102 }, anrechnung: 101, breakdown: { persons: [{ grossWageEur: 123401, incomeEur: 401 }] },
    })
    expect(taxEstimateEmployee({ ...fixed, bruttoarbeitslohn: 1234.01, lohnsteuer: 1.01, soliWithheldEur: 0.01 }))
      .toMatchObject({ result: { from: 1.02, to: 1.02 }, anrechnung: 1.01 })
  })

  it('nets two wages, a loss and an overpayment in cents and keeps the number of children unscaled', () => {
    const person = { kind: 'employee' as const, grossWage: asCents(123401), wageTax: asCents(1), socialSecurity: zero, commuteAllowance: zero, selfPaidHealthCare: zero, soliWithheldEur: zero }
    const result = estimateMarriedCoupleCents({
      year: 2025, a: person, b: person, children: 1, childBenefit: asCents(306000), rentalSurplus: asCents(-1), donations: zero,
      business: { a: { tradeEur: asCents(-100) } }, prepayments: { incomeTaxEur: asCents(10001) },
    })
    expect(result).toMatchObject({
      kind: 'spanne', anrechnung: 10003, result: { from: 10003, to: 10003 },
      breakdown: { totalIncomeEur: 701, childAllowance: { childBenefitEur: 306000, allowanceEur: 960000 } },
    })
  })
})
