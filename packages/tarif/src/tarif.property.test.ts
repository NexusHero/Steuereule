// Property-based tests (fast-check) for the tariff, the Solidaritätszuschlag and the church tax.
// Where an example test pins single values, these state rules that must hold for every input: monotonicity, bounds,
// the splitting identity of § 32a Abs. 5, the cent rule, and no NaN or negative tax. Exact values per formula are not
// restated here: pap-reference.test.ts compares every euro with a PAP transcription and reference.test.ts with BMF values.
// A fixed seed keeps a CI run reproducible; a failure prints the shrunk counterexample.
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { capitalFlatTax, progressionClause, incomeTax, churchTaxAmount, soliExemptionLimits, solidaritySurcharge, solidaritySurchargeInCents, splittingTariff } from './tarif'
import { TAX_YEARS, type IncomeTaxYear } from './tax-years'

const YEARS = Object.keys(TAX_YEARS).map(Number) as IncomeTaxYear[]
const SETTINGS = { seed: 20261201, numRuns: 2_000 } as const

const year = fc.constantFrom(...YEARS)
/**
 * Taxable incomes with cents, drawn zone by zone: a uniform range up to 5 Mio. € would put about 94 % of the samples
 * in zone 5, where the tariff is linear and least interesting. Each zone of the year gets its share.
 */
const zvEIn = (y: IncomeTaxYear) => {
  const c = TAX_YEARS[y]
  const cents = (from: number, to: number) => fc.integer({ min: Math.round(from * 100), max: Math.round(to * 100) }).map((v) => v / 100)
  return fc.oneof(
    cents(0, c.basicAllowance),
    cents(c.basicAllowance, c.zone2Upper + 1),
    cents(c.zone2Upper, c.zone3Upper + 1),
    cents(c.zone3Upper, c.zone4Upper + 1),
    cents(c.zone4Upper, 5_000_000),
  )
}
const yearAndZvE = year.chain((y) => zvEIn(y).map((z) => [y, z] as const))
const yearAndTwoZvE = year.chain((y) => fc.tuple(zvEIn(y), zvEIn(y)).map(([a, b]) => [y, a, b] as const))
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
      fc.property(yearAndZvE, ([y, z]) => {
        const tax = incomeTax(z, y)
        expect(Number.isInteger(tax)).toBe(true)
        expect(tax).toBeGreaterThanOrEqual(0)
      }),
      SETTINGS,
    )
  })

  it('more income never means less tax', () => {
    fc.assert(
      fc.property(yearAndTwoZvE, ([y, a, b]) => {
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
      fc.property(yearAndZvE, ([y, z]) => {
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
      fc.property(yearAndZvE, ([y, z]) => {
        expect(incomeTax(z, y)).toBe(incomeTax(Math.floor(z), y))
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
      fc.property(yearAndTwoZvE, ([y, a, b]) => {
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
        const cents = solidaritySurchargeInCents(tax, free)
        expect(Number.isInteger(cents)).toBe(true)
        expect(cents).toBeGreaterThanOrEqual(0)
        if (tax <= free) expect(cents).toBe(0)
        expect(cents * 1000).toBeLessThanOrEqual(tax * 5_500)
        expect(cents * 1000).toBeLessThanOrEqual(Math.max(0, tax - free) * 11_900)
      }),
      SETTINGS,
    )
  })

  it('more income tax never means less Soli', () => {
    fc.assert(
      fc.property(taxAmount, taxAmount, limit, (a, b, free) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        expect(solidaritySurchargeInCents(low, free)).toBeLessThanOrEqual(solidaritySurchargeInCents(high, free))
        expect(solidaritySurcharge(low, free)).toBeLessThanOrEqual(solidaritySurcharge(high, free))
      }),
      SETTINGS,
    )
  })

  it('the Soli in euros is the cent amount, cents included (§ 4 SolZG)', () => {
    fc.assert(
      fc.property(taxAmount, limit, (tax, free) => {
        expect(solidaritySurcharge(tax, free)).toBe(solidaritySurchargeInCents(tax, free) / 100)
      }),
      SETTINGS,
    )
  })
})

describe('§ 51a EStG — properties of the church tax', () => {
  const factor = fc.constantFrom(0.08 as const, 0.09 as const)

  it('no church tax without a factor, and more income tax never means less church tax', () => {
    fc.assert(
      fc.property(taxAmount, taxAmount, factor, (a, b, f) => {
        const [low, high] = a <= b ? [a, b] : [b, a]
        expect(churchTaxAmount(low, 0)).toBe(0)
        expect(churchTaxAmount(low, f)).toBeLessThanOrEqual(churchTaxAmount(high, f))
      }),
      SETTINGS,
    )
  })
})

it.each(YEARS)('splitting follows the combined cents at every zone boundary in %i', (y) => {
  const c = TAX_YEARS[y]
  for (const boundary of [c.basicAllowance, c.zone2Upper, c.zone3Upper, c.zone4Upper]) {
    for (const offset of [-1, 0, 1, 99, 100, 199, 200]) {
      const cents = (boundary + 1) * 200 + offset
      for (let share = 0; share < 100; share++) {
        expect(splittingTariff(share / 100, (cents - share) / 100, y)).toBe(2 * incomeTax(Math.floor(cents / 200), y))
      }
    }
  }
})

it('preserves the tariff result when the rate base stays unchanged', () => {
  // The caller-supplied rate function may retain fractions until the final calculation.
  expect(progressionClause(() => 101.5, 40000, 0)).toBe(101.5)
})

it('does not ask the supplied tariff for a rate on a non-positive base', () => {
  const unexpected = () => { throw new Error('Tariff must not be evaluated') }
  expect(progressionClause(unexpected, 0, 1000)).toBe(0)
  expect(progressionClause(unexpected, 1000, -1000)).toBe(0)
})

it.each(YEARS)('normalises negative zero to an unsigned zero tax in %i', y => {
  expect(capitalFlatTax(-0, y)).toBe(0)
})
