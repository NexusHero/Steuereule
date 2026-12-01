// Property-based tests (fast-check) for the tariff, the Solidaritätszuschlag and the church tax.
// Where an example test pins single values, these state rules that must hold for every input:
// monotonicity, bounds, the splitting identity, the rounding rules, and no NaN or negative tax.
// A fixed seed keeps a CI run reproducible; a failure prints the shrunk counterexample.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { churchTaxOnIncome } from '../domains/church-tax'
import {
  TAX_YEARS,
  incomeTax,
  kirchensteuer,
  soliExemptionLimits,
  solidaritaetszuschlag,
  solidaritaetszuschlagInCents,
  splittingTariff,
  type IncomeTaxYear,
} from './tarif'

const YEARS = Object.keys(TAX_YEARS).map(Number) as IncomeTaxYear[]
const SETTINGS = { seed: 20261201, numRuns: 2_000 } as const

const year = fc.constantFrom(...YEARS)
/** Taxable incomes from 0 to 5 Mio. €, with cents, so all five zones and the fractions are hit. */
const zvE = fc.integer({ min: 0, max: 500_000_000 }).map((cents) => cents / 100)
/** Whole-euro incomes around the zone boundaries, where off-by-one errors live. */
const nearBoundary = year.chain((y) => {
  const c = TAX_YEARS[y]
  return fc
    .constantFrom(c.basicAllowance, c.zone2Upper, c.zone3Upper, c.zone4Upper)
    .chain((b) => fc.integer({ min: -3, max: 3 }).map((d) => ({ year: y, zvE: b + d })))
})
const taxAmount = fc.integer({ min: 0, max: 3_000_000 })

describe('§ 32a EStG — properties of the Grundtarif', () => {
  it('the tax is a whole, finite, non-negative number of euros', () => {
    fc.assert(
      fc.property(year, zvE, (y, z) => {
        const tax = incomeTax(z, y)
        expect(Number.isInteger(tax)).toBe(true)
        expect(tax).toBeGreaterThanOrEqual(0)
      }),
      SETTINGS,
    )
  })

  it('more income never means less tax', () => {
    fc.assert(
      fc.property(year, zvE, zvE, (y, a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        expect(incomeTax(low, y)).toBeLessThanOrEqual(incomeTax(high, y))
      }),
      SETTINGS,
    )
  })

  it('one euro more raises the tax by at most one euro (top rate 45 % < 100 %)', () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 0, max: 5_000_000 }), (y, z) => {
        const step = incomeTax(z + 1, y) - incomeTax(z, y)
        expect(step).toBeGreaterThanOrEqual(0)
        expect(step).toBeLessThanOrEqual(1)
      }),
      SETTINGS,
    )
    fc.assert(
      fc.property(nearBoundary, ({ year: y, zvE: z }) => {
        const step = incomeTax(z + 1, y) - incomeTax(z, y)
        expect(step).toBeGreaterThanOrEqual(0)
        expect(step).toBeLessThanOrEqual(1)
      }),
      SETTINGS,
    )
  })

  it('nothing up to the Grundfreibetrag, and never more than 45 % of the income', () => {
    fc.assert(
      fc.property(year, zvE, (y, z) => {
        const tax = incomeTax(z, y)
        if (z <= TAX_YEARS[y].basicAllowance) expect(tax).toBe(0)
        expect(tax).toBeLessThanOrEqual(0.45 * z)
      }),
      SETTINGS,
    )
  })

  it('the average rate never falls as income rises (progression)', () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 1, max: 5_000_000 }), fc.integer({ min: 1, max: 5_000_000 }), (y, a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        // Cross-multiplied to stay in whole numbers; the floor to whole euros can cost the lower
        // income at most one euro of its tax, so its average rate is compared with that euro added.
        expect(incomeTax(low, y) * high).toBeLessThanOrEqual((incomeTax(high, y) + 1) * low)
      }),
      SETTINGS,
    )
  })

  it('cents in the taxable income are dropped before the tariff (§ 32a Abs. 1 Satz 1 EStG)', () => {
    fc.assert(
      fc.property(year, zvE, (y, z) => {
        expect(incomeTax(z, y)).toBe(incomeTax(Math.floor(z), y))
      }),
      SETTINGS,
    )
  })

  it('above the start of zone 5 the tax is exactly 45 % of the income less the subtrahend, rounded down', () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 277_826, max: 10_000_000 }), (y, z) => {
        const subtrahendCents = Math.round(TAX_YEARS[y].zone5Sub * 100)
        expect(incomeTax(z, y)).toBe(Math.floor((z * 45 - subtrahendCents) / 100))
      }),
      SETTINGS,
    )
  })

  it('a negative, infinite or NaN income is refused instead of producing a tax', () => {
    fc.assert(
      fc.property(year, fc.oneof(fc.double({ max: -Number.MIN_VALUE, noNaN: true }), fc.constant(Number.NaN), fc.constant(Number.POSITIVE_INFINITY)), (y, bad) => {
        expect(() => incomeTax(bad, y)).toThrow(RangeError)
      }),
      SETTINGS,
    )
  })
})

describe('§ 32a Abs. 5 EStG — properties of the Splittingtarif', () => {
  it('splitting is twice the Grundtarif on half the joint income', () => {
    fc.assert(
      fc.property(year, zvE, zvE, (y, a, b) => {
        expect(splittingTariff(a, b, y)).toBe(2 * incomeTax(Math.floor((a + b) / 2), y))
      }),
      SETTINGS,
    )
  })

  it('only the joint income counts: the split between the spouses and their order do not matter', () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 0, max: 10_000_000 }), fc.double({ min: 0, max: 1, noNaN: true }), (y, total, share) => {
        const a = Math.floor(total * share)
        expect(splittingTariff(a, total - a, y)).toBe(splittingTariff(total, 0, y))
        expect(splittingTariff(a, total - a, y)).toBe(splittingTariff(total - a, a, y))
      }),
      SETTINGS,
    )
  })

  it('splitting never costs more than two separate Grundtarife (convexity), and is an even number', () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 0, max: 5_000_000 }), fc.integer({ min: 0, max: 5_000_000 }), (y, a, b) => {
        const joint = splittingTariff(a, b, y)
        expect(joint % 2).toBe(0)
        // The unrounded tariff T is convex, so 2·T(h) ≤ T(a) + T(b) for h = ⌊(a+b)/2⌋. Rounding: the
        // left side 2·⌊T(h)⌋ is a whole number below ⌊T(a)⌋ + ⌊T(b)⌋ + 2, so the bound is that sum + 1
        // and no wider (in zone 4, where T is linear, the + 1 is reached, e.g. 2022: 245.215 / 101.432 €).
        expect(joint).toBeLessThanOrEqual(incomeTax(a, y) + incomeTax(b, y) + 1)
      }),
      SETTINGS,
    )
  })

  it('more joint income never means less tax', () => {
    fc.assert(
      fc.property(year, fc.integer({ min: 0, max: 10_000_000 }), fc.integer({ min: 0, max: 10_000_000 }), (y, a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        expect(splittingTariff(low, 0, y)).toBeLessThanOrEqual(splittingTariff(high, 0, y))
      }),
      SETTINGS,
    )
  })
})

describe('SolZG — properties of the Solidaritätszuschlag', () => {
  const limit = fc.tuple(year, fc.boolean()).map(([y, joint]) => (joint ? soliExemptionLimits(y).joint : soliExemptionLimits(y).single))

  it('in cents: whole, non-negative, nothing up to the Freigrenze, at most 5,5 % and at most 11,9 % of the excess', () => {
    fc.assert(
      fc.property(taxAmount, limit, (tax, free) => {
        const cents = solidaritaetszuschlagInCents(tax, free)
        expect(Number.isInteger(cents)).toBe(true)
        expect(cents).toBeGreaterThanOrEqual(0)
        if (tax <= free) expect(cents).toBe(0)
        expect(cents * 1000).toBeLessThanOrEqual(tax * 5_500)
        expect(cents * 1000).toBeLessThanOrEqual(Math.max(0, tax - free) * 11_900)
      }),
      SETTINGS,
    )
  })

  it('in cents: exactly the smaller of 5,5 % and 11,9 % of the excess, each rounded down to the cent (§ 4 SolZG)', () => {
    fc.assert(
      fc.property(taxAmount, limit, (tax, free) => {
        const expected = tax <= free ? 0 : Math.min(Math.floor((tax * 55) / 10), Math.floor(((tax - free) * 119) / 10))
        expect(solidaritaetszuschlagInCents(tax, free)).toBe(expected)
      }),
      SETTINGS,
    )
  })

  it('more income tax never means less Soli', () => {
    fc.assert(
      fc.property(taxAmount, taxAmount, limit, (a, b, free) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        expect(solidaritaetszuschlagInCents(low, free)).toBeLessThanOrEqual(solidaritaetszuschlagInCents(high, free))
        expect(solidaritaetszuschlag(low, free)).toBeLessThanOrEqual(solidaritaetszuschlag(high, free))
      }),
      SETTINGS,
    )
  })

  it('the whole-euro Soli is the cent amount rounded down to euros', () => {
    fc.assert(
      fc.property(taxAmount, limit, (tax, free) => {
        expect(solidaritaetszuschlag(tax, free)).toBe(Math.floor(solidaritaetszuschlagInCents(tax, free) / 100))
      }),
      SETTINGS,
    )
  })
})

describe('§ 51a EStG — properties of the church tax', () => {
  const factor = fc.constantFrom(0.08 as const, 0.09 as const)
  const percent = (f: 0.08 | 0.09) => (f === 0.08 ? 8 : 9)

  it('exactly 8 % or 9 % of the income tax, rounded down to the euro', () => {
    fc.assert(
      fc.property(taxAmount, factor, (tax, f) => {
        expect(kirchensteuer(tax, f)).toBe(Math.floor((tax * percent(f)) / 100))
      }),
      SETTINGS,
    )
  })

  it('no church tax without a factor, and more income tax never means less church tax', () => {
    fc.assert(
      fc.property(taxAmount, taxAmount, factor, (a, b, f) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        expect(kirchensteuer(low, 0)).toBe(0)
        expect(kirchensteuer(low, f)).toBeLessThanOrEqual(kirchensteuer(high, f))
      }),
      SETTINGS,
    )
  })

  it('on the estimate: Berlin takes 9 % capped at 3 % of the zvE, Bayern 8 % without a cap, both rounded down exactly', () => {
    const member = { kind: 'member', church: 'EV' } as const
    fc.assert(
      fc.property(year, fc.integer({ min: 0, max: 5_000_000 }), (y, z) => {
        const tax = incomeTax(z, y)
        const at = (state: 'BE' | 'BY') =>
          churchTaxOnIncome({ year: y, membership: member, state, postalCode: null, basis: { from: tax, to: tax }, zvE: { from: z, to: z } })
        expect(at('BE')).toMatchObject({ kind: 'spanne', due: { from: Math.min(Math.floor((tax * 9) / 100), Math.floor((z * 3) / 100)) } })
        expect(at('BY')).toMatchObject({ kind: 'spanne', due: { from: Math.floor((tax * 8) / 100) } })
      }),
      SETTINGS,
    )
  })
})
