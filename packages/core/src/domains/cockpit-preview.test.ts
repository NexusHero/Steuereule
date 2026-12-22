import { describe, expect, it } from 'vitest'
import { asCents, centsFromEuro } from '../common/cents'
import { annualRentEuros } from './rental'
import { previewDifference } from './submission'

describe('cockpit corrections', () => {
  it('compares cents before formatting even across a rounding boundary', () => {
    const range = (n: number) => ({ from: centsFromEuro(n), to: centsFromEuro(n) })
    expect(previewDifference(range(100.49), range(100.51))).toBe(2)
    expect(previewDifference(range(-10), range(-12))).toBe(-200)
  })

  it('only accepts full annual euros for the months actually let', () => {
    expect(annualRentEuros(asCents(80025), 8)).toBe(6402)
    expect(annualRentEuros(asCents(80099), 8)).toBeNull()
    for (const n of [0, 0.5, 13]) expect(annualRentEuros(asCents(10000), n)).toBeNull()
  })
})
