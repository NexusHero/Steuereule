import { centsFromEuro as eur } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from '../../math/tarif'
import { coldProgression, realReferenceYear, realValue, type ConsumerPriceIndex } from './real-figures'

// A small fixture table, not Destatis' figures: 2022 = 100, 2023 = 105, 2024 = 110, 2025 provisional.
const cpi: ConsumerPriceIndex = {
  source: 'Fixture table',
  dataYear: 2025,
  finalThroughYear: 2024,
  index: { 2022: 100, 2023: 105, 2024: 110, 2025: 112 },
}

describe('realReferenceYear', () => {
  it('is the newest year with a final index', () => {
    expect(realReferenceYear(cpi)).toBe(2024)
  })
  it('is none when no final year has an index', () => {
    expect(realReferenceYear({ ...cpi, index: {} })).toBeNull()
  })
})

describe('realValue', () => {
  it('scales an exact figure to the prices of the reference year and keeps it exact', () => {
    expect(realValue({ tier: 'bescheid', value: eur(50_000), source: 'lohnsteuerbescheinigung' }, 2022, cpi)).toEqual({ tier: 'bescheid', value: eur(55_000), referenceYear: 2024 })
  })
  it('scales both ends of an estimate and keeps it a range', () => {
    expect(realValue({ tier: 'schaetzung', range: { from: eur(10_000), to: eur(21_000) }, source: 'schaetzung' }, 2023, cpi)).toEqual({ tier: 'schaetzung', range: { from: eur(10_476), to: eur(22_000) }, referenceYear: 2024 })
  })
  it('has no real figure for an open year, a year without a final index or a year without an index', () => {
    expect(realValue({ tier: 'offen', missing: ['x'] }, 2023, cpi)).toBeNull()
    expect(realValue({ tier: 'bescheid', value: eur(1), source: 'bescheid' }, 2025, cpi)).toBeNull()
    expect(realValue({ tier: 'bescheid', value: eur(1), source: 'bescheid' }, 2019, cpi)).toBeNull()
  })
})

describe('coldProgression', () => {
  it('is the tax of the old taxable income raised by the price change under the new tariff, minus the old tax raised by it', () => {
    const result = coldProgression({ previous: { year: 2023, taxableIncome: eur(40_000), filingType: 'einzel' }, current: { year: 2024, filingType: 'einzel' }, cpi })
    if (result.kind !== 'computed') throw new Error('expected a figure')
    const p = 110 / 105 - 1
    expect(result.priceChange).toBeCloseTo(p * 100, 1)
    expect(result.taxAtNewTariff).toBe(eur(Math.round(incomeTax(Math.round(40_000 * (1 + p)), 2024))))
    expect(result.taxRaised).toBe(eur(Math.round(incomeTax(40_000, 2023) * (1 + p))))
    expect(result.amount).toBe(result.taxAtNewTariff - result.taxRaised)
  })
  it('uses the splitting tariff for a joint return', () => {
    const result = coldProgression({ previous: { year: 2023, taxableIncome: eur(80_000), filingType: 'zusammen' }, current: { year: 2024, filingType: 'zusammen' }, cpi })
    if (result.kind !== 'computed') throw new Error('expected a figure')
    expect(result.taxRaised).toBe(eur(Math.round(splittingTariff(80_000, 0, 2023) * (110 / 105))))
  })
  it('has no figure across a change of the filing type, years that do not follow, or a year without a final index', () => {
    expect(coldProgression({ previous: { year: 2023, taxableIncome: eur(1), filingType: 'einzel' }, current: { year: 2024, filingType: 'zusammen' }, cpi })).toEqual({ kind: 'none', reason: 'veranlagungsart-gewechselt' })
    expect(coldProgression({ previous: { year: 2022, taxableIncome: eur(1), filingType: 'einzel' }, current: { year: 2024, filingType: 'einzel' }, cpi })).toEqual({ kind: 'none', reason: 'jahre-nicht-aufeinanderfolgend' })
    expect(coldProgression({ previous: { year: 2024, taxableIncome: eur(1), filingType: 'einzel' }, current: { year: 2025, filingType: 'einzel' }, cpi })).toEqual({ kind: 'none', reason: 'kein-index' })
  })
})
