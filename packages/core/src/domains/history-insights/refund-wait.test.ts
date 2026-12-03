import { describe, expect, it } from 'vitest'
import { incomeTax } from '../../math/tarif'
import { refundWait, workExpenseAllowanceHint } from './refund-wait'

describe('refundWait', () => {
  it('counts whole months from the middle of the tax year to the day of the Bescheid', () => {
    expect(refundWait({ year: 2022, assessmentDate: '2023-09-14', refund: 800 })).toEqual({ year: 2022, months: 14, from: '2022-07-01', to: '2023-09-14' })
  })
  it('does not count a month that is not full', () => {
    expect(refundWait({ year: 2022, assessmentDate: '2023-08-31', refund: 800 })?.months).toBe(13)
    expect(refundWait({ year: 2022, assessmentDate: '2023-09-01', refund: 800 })?.months).toBe(14)
  })
  it('has nothing for a back payment, no refund, no Bescheid date or a Bescheid before the middle of its year', () => {
    expect(refundWait({ year: 2022, assessmentDate: '2023-09-14', refund: -10 })).toBeNull()
    expect(refundWait({ year: 2022, assessmentDate: '2023-09-14', refund: 0 })).toBeNull()
    expect(refundWait({ year: 2022, assessmentDate: null, refund: 800 })).toBeNull()
    expect(refundWait({ year: 2022, assessmentDate: '2022-03-01', refund: 800 })).toBeNull()
  })
})

describe('workExpenseAllowanceHint', () => {
  const base = { year: 2024, filingType: 'einzel' as const, taxableIncome: 40_000, lumpSum: 1_230 }
  it('names the tax the work expenses above the lump sum saved, and suggests the allowance when it is most of the refund and above the limit', () => {
    const hint = workExpenseAllowanceHint({ ...base, workExpenses: 4_000, refund: 1_000 })
    const saved = Math.round(incomeTax(40_000 + 2_770, 2024) - incomeTax(40_000, 2024))
    expect(hint).toEqual({ excess: 2_770, taxSaved: saved, mostOfRefund: saved * 2 > 1_000, suggestAllowance: saved * 2 > 1_000 })
    expect(hint.suggestAllowance).toBe(true)
  })
  it('does not suggest it when the work expenses stay below the lump sum', () => {
    expect(workExpenseAllowanceHint({ ...base, workExpenses: 1_000, refund: 1_000 })).toEqual({ excess: 0, taxSaved: 0, mostOfRefund: false, suggestAllowance: false })
  })
  it('does not suggest it when the excess is not above the 600 € limit of § 39a Abs. 2 Satz 4 EStG', () => {
    const hint = workExpenseAllowanceHint({ ...base, workExpenses: 1_230 + 600, refund: 100 })
    expect(hint.mostOfRefund).toBe(true)
    expect(hint.suggestAllowance).toBe(false)
  })
  it('does not call work expenses most of a refund they are not most of', () => {
    expect(workExpenseAllowanceHint({ ...base, workExpenses: 2_500, refund: 5_000 }).mostOfRefund).toBe(false)
  })
})
