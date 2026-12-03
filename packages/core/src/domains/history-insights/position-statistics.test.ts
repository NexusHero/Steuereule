import { describe, expect, it } from 'vitest'
import { workExpensesAgainstAverages, type GrossWageClassAverages } from './position-statistics'

// A small fixture table, not Destatis' figures.
const averages: GrossWageClassAverages = {
  source: 'Fixture table 99999-01',
  dataYear: 2022,
  classes: [
    { lowerBoundEur: 0, upperBoundEur: 20_000, averageWorkExpensesEur: 1_100 },
    { lowerBoundEur: 20_000, upperBoundEur: 50_000, averageWorkExpensesEur: 1_500 },
    { lowerBoundEur: 50_000, upperBoundEur: null, averageWorkExpensesEur: 2_400 },
  ],
}

describe('workExpensesAgainstAverages', () => {
  it('reports a person whose work expenses are below the average of the class of their gross wage', () => {
    const result = workExpensesAgainstAverages([{ person: 'A', grossWage: 30_000, workExpenses: 900 }], averages)
    expect(result).toEqual({
      source: 'Fixture table 99999-01',
      dataYear: 2022,
      hints: [{ person: 'A', grossWage: 30_000, workExpenses: 900, average: 1_500, class: { lowerBoundEur: 20_000, upperBoundEur: 50_000 } }],
    })
  })
  it('takes the lower bound into the class and the upper bound out of it', () => {
    const at = (grossWage: number) => workExpensesAgainstAverages([{ person: 'A', grossWage, workExpenses: 0 }], averages)!.hints[0]!.average
    expect(at(20_000)).toBe(1_500)
    expect(at(19_999)).toBe(1_100)
    expect(at(50_000)).toBe(2_400)
    expect(at(900_000)).toBe(2_400)
  })
  it('says nothing about a person at or above the average, and compares each person on their own', () => {
    const result = workExpensesAgainstAverages(
      [
        { person: 'A', grossWage: 30_000, workExpenses: 1_500 },
        { person: 'B', grossWage: 60_000, workExpenses: 2_000 },
      ],
      averages,
    )
    expect(result!.hints.map((h) => h.person)).toEqual(['B'])
  })
  it('has no comparison when nobody is below, or without a table', () => {
    expect(workExpensesAgainstAverages([{ person: 'A', grossWage: 30_000, workExpenses: 2_000 }], averages)).toBeNull()
    expect(workExpensesAgainstAverages([{ person: 'A', grossWage: 30_000, workExpenses: 0 }], null)).toBeNull()
  })
  it('skips a person without a class for their wage', () => {
    expect(workExpensesAgainstAverages([{ person: 'A', grossWage: -1, workExpenses: 0 }], averages)).toBeNull()
  })
})
