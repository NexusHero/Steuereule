import { centsFromEuro as eur } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from '../../math/tarif'
import { taxRateSplit, type TaxRateYear } from './tax-rate-split'

// ADR-0120: the change of the average tax rate between two Bescheid years, split in a fixed order
// (tariff, then income, then deductions). The parts add up to the change exactly.

const single = (year: number, income: number, taxableIncome: number): TaxRateYear => ({ year, filingType: 'einzel', income: eur(income), taxableIncome: eur(taxableIncome), tax: eur(incomeTax(taxableIncome, year)) })
const joint = (year: number, income: number, taxableIncome: number): TaxRateYear => ({ year, filingType: 'zusammen', income: eur(income), taxableIncome: eur(taxableIncome), tax: eur(splittingTariff(taxableIncome, 0, year)) })
const sum = (p: { tariff: number; income: number; deductions: number; other: number }) => Math.round((p.tariff + p.income + p.deductions + p.other) * 100) / 100

describe('taxRateSplit', () => {
  it('puts the whole change on the tariff when income and deductions stay as they were', () => {
    const result = taxRateSplit(single(2023, 60_000, 50_000), single(2024, 60_000, 50_000))
    expect(result.kind).toBe('split')
    if (result.kind !== 'split') return
    expect(result.parts.income).toBe(0)
    expect(result.parts.deductions).toBe(0)
    expect(result.parts.tariff).toBeLessThan(0) // the basic allowance and the zones moved up in 2024
    expect(result.parts.tariff).toBe(result.change)
  })

  it('puts the change on the income when only the income grows and the deductions stay (progression)', () => {
    // Same year twice would not be consecutive; the tariff step is zero only if both years share a tariff, so measure by difference.
    const result = taxRateSplit(single(2024, 50_000, 40_000), single(2025, 60_000, 50_000))
    if (result.kind !== 'split') throw new Error('expected a split')
    expect(result.parts.deductions).toBe(0) // deductions 10.000 in both years
    expect(result.parts.income).toBeGreaterThan(0) // more income, higher average rate
  })

  it('puts the change on the deductions when only they grow', () => {
    const result = taxRateSplit(single(2024, 60_000, 50_000), single(2025, 60_000, 45_000))
    if (result.kind !== 'split') throw new Error('expected a split')
    expect(result.parts.income).toBe(0)
    expect(result.parts.deductions).toBeLessThan(0)
  })

  it('adds the parts up to the change exactly, for a joint return too', () => {
    for (const [a, b] of [
      [joint(2022, 90_000, 70_000), joint(2023, 96_000, 72_500)],
      [single(2023, 41_234, 30_117), single(2024, 47_890, 34_001)],
      [joint(2024, 120_000, 99_000), joint(2025, 118_000, 101_500)],
    ] as const) {
      const result = taxRateSplit(a, b)
      if (result.kind !== 'split') throw new Error('expected a split')
      expect(sum(result.parts)).toBe(result.change)
      expect(Math.round((result.rateTo - result.rateFrom) * 100) / 100).toBe(result.change)
    }
  })

  it('names the rates the steps went through, in the fixed order, for the derivation', () => {
    const result = taxRateSplit(single(2023, 60_000, 50_000), single(2024, 64_000, 52_000))
    if (result.kind !== 'split') throw new Error('expected a split')
    expect(result.steps.map((s) => s.step)).toEqual(['start', 'tariff', 'income', 'deductions'])
    expect(result.steps[3]!.rate).toBeCloseTo(result.rateTo, 0)
  })

  it('keeps a Bescheid tax the tariff does not explain apart, as "other", so the sum still holds', () => {
    const prev = { ...single(2023, 60_000, 50_000), tax: eur(incomeTax(50_000, 2023) + 500) }
    const result = taxRateSplit(prev, single(2024, 60_000, 50_000))
    if (result.kind !== 'split') throw new Error('expected a split')
    expect(result.parts.other).not.toBe(0)
    expect(sum(result.parts)).toBe(result.change)
  })

  it('has no split without a year before, across a change of the filing type, or for years that do not follow each other', () => {
    expect(taxRateSplit(null, single(2024, 60_000, 50_000))).toEqual({ kind: 'none', reason: 'kein-vorjahr' })
    expect(taxRateSplit(single(2023, 60_000, 50_000), joint(2024, 60_000, 50_000))).toEqual({ kind: 'none', reason: 'veranlagungsart-gewechselt' })
    expect(taxRateSplit(single(2022, 60_000, 50_000), single(2024, 60_000, 50_000))).toEqual({ kind: 'none', reason: 'jahre-nicht-aufeinanderfolgend' })
  })

  it('has no split for a year without income or a year the tariff does not cover', () => {
    expect(taxRateSplit(single(2023, 0, 0), single(2024, 60_000, 50_000))).toEqual({ kind: 'none', reason: 'kein-einkommen' })
    expect(taxRateSplit({ year: 2019, filingType: 'einzel', income: eur(60_000), taxableIncome: eur(50_000), tax: eur(9_000) }, { year: 2020, filingType: 'einzel', income: eur(60_000), taxableIncome: eur(50_000), tax: eur(9_000) })).toEqual({ kind: 'none', reason: 'kein-tarif' })
  })
})
