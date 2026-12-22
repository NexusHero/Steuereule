import { describe, expect, it } from 'vitest'
import { asCents } from '../common/cents'
import { reconcileSettlement, paymentVariant } from './settlement'

const line = (n: number) => ({ amount: asCents(n) })
const left = { vorauszahlungen: line(9000), anrechnung: line(10000), lohnsteuer: line(8000), erstattung: line(-10000) }

describe('settlement differences in cents', () => {
  it('changes just the payment assumption and keeps a missing basis open', () => {
    const right = { vorauszahlungen: line(0), erstattung: line(0) }
    expect(paymentVariant(left, right)).toEqual({ before: -10000, after: -19000, effect: -9000, remainder: 19000 })
    expect(paymentVariant(left, {})).toBeNull()
    expect(paymentVariant({}, right)).toBeNull()
    expect(left.erstattung.amount).toBe(-10000)
  })
  it('explains opposing payments without counting wage tax twice', () => {
    const right = { vorauszahlungen: line(0), anrechnung: line(22000), lohnsteuer: line(20000), erstattung: line(-7000) }
    const result = reconcileSettlement(left, right)
    expect(result).toMatchObject({ difference: 3000, remainder: 0 })
    expect(result.steps.map(s => s.effect)).toEqual([12000, -9000])
    expect(reconcileSettlement(right, left).difference).toBe(-3000)
  })
  it('retains countervailing differences, missing figures and the unexplained rest', () => {
    const same = reconcileSettlement(left, { ...left, vorauszahlungen: line(0), anrechnung: line(19000) })
    expect(same.steps).toHaveLength(2)
    expect(same.difference).toBe(0)
    expect(reconcileSettlement(left, { lohnsteuer: line(0), erstattung: line(-3000) })).toMatchObject({ remainder: 7000, steps: [] })
    expect(reconcileSettlement(left, {})).toMatchObject({ remainder: null, difference: null })
    expect(reconcileSettlement({ festgesetzteSteuer: line(12300) }, { festgesetzteSteuer: line(12301) }).steps[0]?.effect).toBe(-1)
  })
})
