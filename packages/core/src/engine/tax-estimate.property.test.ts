import { centsFromEuro } from '../common/cents'
// Property-based tests (fast-check) for the employee estimate: whatever plausible figures a user
// enters, every amount is a finite number, no tax is negative, and every range runs from low to high.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { TAX_YEARS } from '../math/tarif'
import { taxEstimateEmployee, type EmployeeEstimateInput } from './tax-estimate'

const SETTINGS = { seed: 20261201, numRuns: 1_000 } as const
const euros = (max: number) => fc.integer({ min: 0, max })

const input: fc.Arbitrary<EmployeeEstimateInput> = fc.record({
  year: fc.constantFrom(...Object.keys(TAX_YEARS).map(Number)),
  bruttoarbeitslohn: euros(1_000_000),
  lohnsteuer: euros(400_000),
  soliWithheldEur: fc.oneof(fc.constant('derive-from-wage-tax' as const), euros(25_000)),
  sozialversicherung: euros(60_000),
  commuterAllowance: euros(20_000),
  otherIncomeRelatedExpenses: euros(20_000),
  donations: euros(50_000),
  selfPaidKvPv: euros(20_000),
  householdReductionEur: fc.option(euros(10_000), { nil: undefined }),
  healthExpensesCent: fc.option(euros(50_000).map(centsFromEuro), { nil: undefined }),
  singleParent: fc.option(fc.boolean(), { nil: undefined }),
  wageReplacementEur: fc.option(euros(60_000), { nil: undefined }),
  churchTax: fc.option(
    fc.record({
      membership: fc.constantFrom({ kind: 'none' } as const, { kind: 'unknown' } as const, { kind: 'member', church: 'EV' } as const, { kind: 'member', church: 'RK' } as const),
      state: fc.constantFrom('BE' as const, 'BY' as const, 'NW' as const, null),
      postalCode: fc.constant(null),
      withheld: fc.option(euros(30_000), { nil: null }),
      children: fc.integer({ min: 0, max: 4 }),
    }),
    { nil: undefined },
  ),
})

/** Every number anywhere in the result, with its path, so a NaN deep inside is named. */
function numbers(value: unknown, path = 'result'): [string, number][] {
  if (typeof value === 'number') return [[path, value]]
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, v]) => numbers(v, `${path}.${key}`))
}

describe('tax estimate (employee) — properties', () => {
  it('every amount is finite, no tax is negative, every range is ordered', () => {
    fc.assert(
      fc.property(input, (e) => {
        const result = taxEstimateEmployee(e)
        expect(result.kind).toBe('spanne')
        if (result.kind !== 'spanne') return
        expect(numbers(result).filter(([, n]) => !Number.isFinite(n))).toEqual([])
        for (const range of [result.taxableIncome, result.incomeTax, result.solidaritaetszuschlag, result.result, result.provision]) {
          expect(range.from).toBeLessThanOrEqual(range.to)
        }
        expect(result.taxableIncome.from).toBeGreaterThanOrEqual(0)
        expect(result.incomeTax.from).toBeGreaterThanOrEqual(0)
        expect(result.solidaritaetszuschlag.from).toBeGreaterThanOrEqual(0)
        if (result.churchTax?.kind === 'spanne') {
          expect(result.churchTax.due.from).toBeGreaterThanOrEqual(0)
          expect(result.churchTax.due.from).toBeLessThanOrEqual(result.churchTax.due.to)
        }
      }),
      SETTINGS,
    )
  })

  it('a higher gross wage, all else equal, never lowers the estimated income tax', () => {
    fc.assert(
      fc.property(input, euros(200_000), (e, raise) => {
        const before = taxEstimateEmployee(e)
        const after = taxEstimateEmployee({ ...e, bruttoarbeitslohn: e.bruttoarbeitslohn + raise })
        if (before.kind !== 'spanne' || after.kind !== 'spanne') throw new Error('supported year expected')
        expect(after.incomeTax.from).toBeGreaterThanOrEqual(before.incomeTax.from)
        expect(after.incomeTax.to).toBeGreaterThanOrEqual(before.incomeTax.to)
      }),
      SETTINGS,
    )
  })
})
