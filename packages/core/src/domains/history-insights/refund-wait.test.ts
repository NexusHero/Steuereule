import { describe, expect, it } from 'vitest'
import { refundWait } from './refund-wait'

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
