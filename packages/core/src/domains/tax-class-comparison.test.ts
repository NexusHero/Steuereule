import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compareTaxClasses, TAX_CLASS_COMBINATIONS, type TaxClassComparisonInput } from './tax-class-comparison'

// The couple of the ticket (#651): 60.000 € and 25.000 € a year, 2026, statutory insurance, average Zusatzbeitrag.
const couple: TaxClassComparisonInput = { year: 2026, partnerA: { annualGross: 60_000 }, partnerB: { annualGross: 25_000 } }

/** The BMF Faktorverfahren calculator's values for the couple (literal BMF output, packages/tarif fixture). */
const bmf = (JSON.parse(readFileSync(new URL('../../../tarif/src/__fixtures__/bmf-lohnsteuer.2026.json', import.meta.url), 'utf8')) as {
  readonly couples: readonly { readonly grossA: number; readonly grossB: number; readonly y: number; readonly factorShown: number }[]
}).couples.find((c) => c.grossA === 60_000 && c.grossB === 25_000)!

describe('compareTaxClasses — the contract: one annual tax, only timing moves', () => {
  const r = compareTaxClasses(couple)

  it('lists III/V, V/III, IV/IV and IV/IV with factor', () => {
    expect(r.variants.map((v) => v.combination)).toEqual([...TAX_CLASS_COMBINATIONS])
  })

  it('the annual tax is the same in every variant; withheld plus settlement is that tax', () => {
    for (const v of r.variants) {
      expect(v.withheldPerYear + v.settlement).toBeCloseTo(r.annualTax.total, 2)
    }
  })

  it('the annual income tax is Y of the BMF Faktorverfahren calculator, and the factor is its factor', () => {
    expect(r.annualTax.incomeTax).toBe(bmf.y)
    expect(r.factor).toBe(bmf.factorShown)
    expect(r.variants.find((v) => v.combination === 'IV/IV-Faktor')!.partnerA.factor).toBe(bmf.factorShown)
  })

  it('III/V withholds less than the year owes (back payment), IV/IV more (refund), the factor nearly exactly', () => {
    const by = Object.fromEntries(r.variants.map((v) => [v.combination, v]))
    expect(by['III/V']!.settlement).toBeGreaterThan(0)
    expect(by['IV/IV']!.settlement).toBeLessThan(0)
    expect(Math.abs(by['IV/IV-Faktor']!.settlement)).toBeLessThan(Math.abs(by['IV/IV']!.settlement))
  })

  it('III/V and the factor make the return mandatory, IV/IV does not (§ 46 Abs. 2 Nr. 3a EStG)', () => {
    expect(r.variants.map((v) => [v.combination, v.filingMandatory])).toEqual([
      ['III/V', true],
      ['V/III', true],
      ['IV/IV', false],
      ['IV/IV-Faktor', true],
    ])
  })

  it('the net per month is gross minus taxes minus the employee contributions, the same contributions in every class', () => {
    for (const v of r.variants) {
      for (const p of [v.partnerA, v.partnerB]) {
        expect(p.net).toBeCloseTo(p.gross - p.wageTax - p.solidaritySurcharge - p.churchTax - p.socialContributions!, 2)
      }
    }
    expect(new Set(r.variants.map((v) => v.partnerB.socialContributions)).size).toBe(1)
  })

  it('the monthly gross is the annual gross over twelve, cents dropped', () => {
    expect(r.variants[0]!.partnerA.gross).toBe(5000)
    expect(r.variants[0]!.partnerB.gross).toBe(2083.33)
  })
})

describe('compareTaxClasses — edges', () => {
  it('only one partner earns: § 46 Abs. 2 Nr. 3a needs both wages, so III/V is not mandatory on that ground', () => {
    const r = compareTaxClasses({ year: 2026, partnerA: { annualGross: 60_000 }, partnerB: { annualGross: 0 } })
    expect(r.variants.find((v) => v.combination === 'III/V')!.filingMandatory).toBe(false)
  })

  it('equal wages: no factor below 1, so the factor variant is not available', () => {
    const r = compareTaxClasses({ year: 2026, partnerA: { annualGross: 40_000 }, partnerB: { annualGross: 40_000 } })
    const f = r.variants.find((v) => v.combination === 'IV/IV-Faktor')!
    expect(r.factor).toBeNull()
    expect(f.available).toBe(false)
  })

  it('a wage in the Übergangsbereich: taxes yes, no net (contributions not modelled there)', () => {
    const r = compareTaxClasses({ year: 2026, partnerA: { annualGross: 60_000 }, partnerB: { annualGross: 18_000 } })
    expect(r.variants[0]!.partnerB.net).toBeNull()
    expect(r.variants[0]!.partnerB.socialContributions).toBeNull()
    expect(r.variants[0]!.partnerA.net).not.toBeNull()
  })

  it('marks the current combination', () => {
    expect(compareTaxClasses({ ...couple, current: 'III/V' }).current).toBe('III/V')
    expect(compareTaxClasses(couple).current).toBeNull()
  })

  it('church tax: withheld and in the annual tax only for the member', () => {
    const r = compareTaxClasses({ ...couple, partnerA: { annualGross: 60_000, churchTaxRate: 0.09 } })
    const iv = r.variants.find((v) => v.combination === 'IV/IV')!
    expect(iv.partnerA.churchTax).toBeGreaterThan(0)
    expect(iv.partnerB.churchTax).toBe(0)
    expect(r.annualTax.churchTax).toBeGreaterThan(0)
    expect(r.annualTax.churchTax).toBeLessThan(Math.floor(r.annualTax.incomeTax * 0.09))
  })

  it('guards', () => {
    expect(() => compareTaxClasses({ ...couple, year: 2024 as 2026 })).toThrow(RangeError)
    expect(() => compareTaxClasses({ ...couple, partnerA: { annualGross: -1 } })).toThrow(RangeError)
  })
})
