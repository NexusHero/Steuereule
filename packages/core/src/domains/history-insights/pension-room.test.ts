import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from '../../math/tarif'
import { getTaxYearParameters } from '../../math/tax-parameters'
import { pensionRoom } from './pension-room'

const cap = (year: number) => getTaxYearParameters(year).provision.maxPensionProvisionEur

describe('pensionRoom', () => {
  it('is the cap of § 10 Abs. 3 EStG of the year minus what is entered', () => {
    const result = pensionRoom({ year: 2024, persons: 1, entered: 10_000, open: false, taxableIncome: null, filingType: 'einzel' })
    expect(result).toMatchObject({ kind: 'computed', cap: cap(2024), entered: 10_000, room: cap(2024) - 10_000, whatIf: null })
  })
  it('doubles the cap for spouses (§ 10 Abs. 3 Satz 2 EStG)', () => {
    expect(pensionRoom({ year: 2024, persons: 2, entered: 0, open: false, taxableIncome: null, filingType: 'zusammen' })).toMatchObject({ cap: 2 * cap(2024), room: 2 * cap(2024) })
  })
  it('has no negative room when more is entered than the cap', () => {
    expect(pensionRoom({ year: 2024, persons: 1, entered: cap(2024) + 500, open: false, taxableIncome: null, filingType: 'einzel' })).toMatchObject({ room: 0 })
  })
  it('shows for an open year what 1.000 € more would bring, as a range over the taxable income range', () => {
    const result = pensionRoom({ year: 2024, persons: 1, entered: 5_000, open: true, taxableIncome: { from: 30_000, to: 60_000 }, filingType: 'einzel' })
    if (result.kind !== 'computed' || result.whatIf === null) throw new Error('expected a what-if')
    expect(result.whatIf.extraEur).toBe(1_000)
    expect(result.whatIf.saving).toEqual({ from: Math.round(incomeTax(30_000, 2024) - incomeTax(29_000, 2024)), to: Math.round(incomeTax(60_000, 2024) - incomeTax(59_000, 2024)) })
    expect(result.whatIf.saving.from).toBeLessThan(result.whatIf.saving.to)
  })
  it('uses the splitting tariff for a joint return', () => {
    const result = pensionRoom({ year: 2024, persons: 2, entered: 0, open: true, taxableIncome: { from: 80_000, to: 80_000 }, filingType: 'zusammen' })
    if (result.kind !== 'computed' || result.whatIf === null) throw new Error('expected a what-if')
    expect(result.whatIf.saving.from).toBe(Math.round(splittingTariff(80_000, 0, 2024) - splittingTariff(79_000, 0, 2024)))
  })
  it('limits the what-if to the room left', () => {
    const result = pensionRoom({ year: 2024, persons: 1, entered: cap(2024) - 400, open: true, taxableIncome: { from: 50_000, to: 50_000 }, filingType: 'einzel' })
    if (result.kind !== 'computed' || result.whatIf === null) throw new Error('expected a what-if')
    expect(result.whatIf.extraEur).toBe(400)
  })
  it('counts only the deductible share of the year (94 % in 2022)', () => {
    const result = pensionRoom({ year: 2022, persons: 1, entered: 0, open: true, taxableIncome: { from: 50_000, to: 50_000 }, filingType: 'einzel' })
    if (result.kind !== 'computed' || result.whatIf === null) throw new Error('expected a what-if')
    expect(result.whatIf.saving.from).toBe(Math.round(incomeTax(50_000, 2022) - incomeTax(50_000 - 940, 2022)))
  })
  it('has no what-if without a taxable income, none for a year that is not open and nothing for a year without a tariff', () => {
    expect(pensionRoom({ year: 2024, persons: 1, entered: 0, open: true, taxableIncome: null, filingType: 'einzel' })).toMatchObject({ whatIf: null })
    expect(pensionRoom({ year: 2019, persons: 1, entered: 0, open: false, taxableIncome: null, filingType: 'einzel' })).toEqual({ kind: 'none', reason: 'kein-tarif' })
  })
})
