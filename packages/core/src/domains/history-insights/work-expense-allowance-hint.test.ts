import { centsFromEuro as eur } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import { incomeTax } from '../../math/tarif'
import { workExpenseAllowanceHint } from './work-expense-allowance-hint'

describe('workExpenseAllowanceHint', () => {
  const base = { year: 2024, filingType: 'einzel' as const, taxableIncome: eur(40_000) }
  const person = (workExpenses: number, lumpSum = 1_230) => ({ workExpenses: eur(workExpenses), lumpSum: eur(lumpSum) })

  it('names the tax the work expenses above the lump sum saved, and suggests the allowance when it is most of the refund and above the limit', () => {
    const hint = workExpenseAllowanceHint({ ...base, persons: [person(4_000)], refund: eur(1_000) })
    const saved = Math.round(incomeTax(40_000 + 2_770, 2024) - incomeTax(40_000, 2024))
    expect(hint).toEqual({ excess: eur(2_770), taxSaved: eur(saved), mostOfRefund: saved * 2 > 1_000, suggestAllowance: saved * 2 > 1_000 })
    expect(hint.suggestAllowance).toBe(true)
  })
  it('takes the excess over the lump sum of each person, not over the couple’s total', () => {
    // A 3.000 and B 800: A is 1.770 above 1.230, B is below. Over the total (3.800 − 2.460) it would be 1.340.
    const hint = workExpenseAllowanceHint({ ...base, filingType: 'zusammen', persons: [person(3_000), person(800)], refund: eur(1_000) })
    expect(hint.excess).toBe(eur(1_770))
  })
  it('does not suggest it when the work expenses stay below the lump sum', () => {
    expect(workExpenseAllowanceHint({ ...base, persons: [person(1_000)], refund: eur(1_000) })).toEqual({ excess: eur(0), taxSaved: eur(0), mostOfRefund: false, suggestAllowance: false })
  })
  it('does not suggest it when the excess is not above the 600 € limit of § 39a Abs. 2 Satz 4 EStG', () => {
    const hint = workExpenseAllowanceHint({ ...base, persons: [person(1_230 + 600)], refund: eur(100) })
    expect(hint.mostOfRefund).toBe(true)
    expect(hint.suggestAllowance).toBe(false)
  })
  it('does not call work expenses most of a refund they are not most of', () => {
    expect(workExpenseAllowanceHint({ ...base, persons: [person(2_500)], refund: eur(5_000) }).mostOfRefund).toBe(false)
  })
})
