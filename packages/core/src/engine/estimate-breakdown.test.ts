import { expect, it } from 'vitest'
import { estimateMarriedCouple } from './married-estimate'
import { taxEstimateEmployee } from './tax-estimate'

it('both filing types omit unused amounts from the displayed breakdown', () => {
  const single = taxEstimateEmployee({
    year: 2025, bruttoarbeitslohn: 42000, lohnsteuer: 6200, sozialversicherung: 8000, commuterAllowance: 0,
    otherIncomeRelatedExpenses: 0, donations: 0, selfPaidKvPv: 0,
  })
  const employee = {
    kind: 'employee', grossWage: 42000, wageTax: 6200, socialSecurity: 8000, commuteAllowance: 0,
    selfPaidHealthCare: 0, soliWithheldEur: 'derive-from-wage-tax',
  } as const
  const joint = estimateMarriedCouple({
    year: 2025, a: employee, b: employee, children: 0, childBenefit: 0, rentalSurplus: 0, donations: 0,
  })
  for (const [index, result] of [single, joint].entries()) {
    if (result.kind !== 'spanne') throw Error('Expected estimate')
    expect(result.breakdown?.persons).toHaveLength(index + 1)
    expect(result.breakdown).not.toHaveProperty('rentalSurplusEur')
    expect(result.breakdown).not.toHaveProperty('capitalFlatTaxEur')
    expect(result.breakdown).not.toHaveProperty('progressionIncomeEur')
  }
})
