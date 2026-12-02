// The wage tax against the BMF's own calculators, to the cent: the Lohnsteuerrechner (monthly Lohnsteuer, Soli and
// Kirchensteuer per tax class, with and without a factor) and the Faktorverfahren calculator (Y, X and the factor of a
// couple, and the annual Lohnsteuer of both in every class combination). The values are literal BMF output in
// __fixtures__/bmf-lohnsteuer.<year>.json (scripts/tax-reference/fetch-bmf-lst.mjs); nothing here is computed with
// the code under test.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { calculateFactor, calculateWageTax, WAGE_TAX_YEARS, type TaxClass, type WageTaxYear } from './wage-tax'

interface WageCase {
  readonly variant?: string
  readonly steuerklasse: TaxClass
  readonly faktor?: number
  readonly monatsbrutto: number
  readonly zusatzbeitrag: number
  readonly kirchensteuersatz: 0 | 0.08 | 0.09
  readonly kinderfreibetraege: number
  readonly pflege: { readonly kinderlosenzuschlag?: boolean; readonly sachsen?: boolean; readonly abschlagKinder?: 0 | 1 | 2 | 3 | 4 }
  readonly lohnsteuer: number
  readonly soli: number
  readonly kirchensteuer: number
}
interface Row {
  readonly first: number
  readonly second: number
  readonly sum: number
  readonly difference: number
}
interface Couple {
  readonly grossA: number
  readonly grossB: number
  readonly y: number
  readonly x: number
  /** Y : X as the calculator shows it, also where it is not below 1. */
  readonly factorShown: number
  readonly annualWageTax: Readonly<Record<'III/V' | 'V/III' | 'IV/IV' | 'IV/IV factor', Row>>
}
interface Fixture {
  readonly year: WageTaxYear
  readonly urls: readonly string[]
  readonly retrieved: string
  readonly cases: readonly WageCase[]
  readonly couples: readonly Couple[]
}

function load(year: WageTaxYear): Fixture {
  return JSON.parse(readFileSync(new URL(`../__fixtures__/bmf-lohnsteuer.${year}.json`, import.meta.url), 'utf8')) as Fixture
}

describe('wage tax — BMF reference values exist for every year', () => {
  for (const year of WAGE_TAX_YEARS) {
    it(`${year}: the fixture names the BMF calculators and covers every class, the factor and couples`, () => {
      const f = load(year)
      expect(f.year).toBe(year)
      for (const url of f.urls) expect(url).toMatch(/^https:\/\/www\.bmf-steuerrechner\.de\//)
      expect(new Set(f.cases.map((c) => c.steuerklasse))).toEqual(new Set([1, 2, 3, 4, 5, 6]))
      expect(f.cases.some((c) => c.faktor !== undefined)).toBe(true)
      expect(f.couples.length).toBeGreaterThan(0)
    })
  }
})

for (const year of WAGE_TAX_YEARS) {
  const fixture = load(year)

  describe(`${year}: Lohnsteuerrechner — monthly Lohnsteuer, Soli and Kirchensteuer to the cent`, () => {
    for (const c of fixture.cases) {
      const label = `class ${c.steuerklasse}${c.faktor ? ` factor ${c.faktor}` : ''}, ${c.monatsbrutto} €${c.variant ? `, ${c.variant}` : ''}`
      it(label, () => {
        const r = calculateWageTax({
          year,
          taxClass: c.steuerklasse,
          ...(c.faktor === undefined ? {} : { factor: c.faktor }),
          gross: c.monatsbrutto,
          healthAdditionalRate: c.zusatzbeitrag,
          // The calculator takes child allowances in classes V and VI too and ignores them there (§ 38b Abs. 2 EStG
          // gives them in I to IV); the API refuses them, so the same BMF value must come out without them.
          childAllowances: c.steuerklasse > 4 ? 0 : c.kinderfreibetraege,
          churchTaxRate: c.kirchensteuersatz,
          care: { childlessSurcharge: c.pflege.kinderlosenzuschlag ?? false, saxony: c.pflege.sachsen ?? false, childDiscounts: c.pflege.abschlagKinder ?? 0 },
        })
        expect({ lohnsteuer: r.wageTax, soli: r.solidaritySurcharge, kirchensteuer: r.churchTax }).toEqual({
          lohnsteuer: c.lohnsteuer,
          soli: c.soli,
          kirchensteuer: c.kirchensteuer,
        })
      })
    }
  })

  describe(`${year}: Faktorverfahren — Y, X, the factor and the annual Lohnsteuer of both`, () => {
    for (const couple of fixture.couples) {
      const partner = (annualGross: number) => ({ annualGross, healthAdditionalRate: fixtureRate(fixture) })
      const annual = (gross: number, taxClass: TaxClass, factor?: number) =>
        calculateWageTax({ year, taxClass, gross, period: 'year', healthAdditionalRate: fixtureRate(fixture), ...(factor === undefined ? {} : { factor }) }).wageTax

      // § 39f Abs. 1 Satz 1 EStG: a factor only below 1.
      const factor = couple.factorShown < 1 ? couple.factorShown : null

      it(`${couple.grossA} € / ${couple.grossB} €: Y ${couple.y}, X ${couple.x}, factor ${couple.factorShown}`, () => {
        expect(calculateFactor({ year, partnerA: partner(couple.grossA), partnerB: partner(couple.grossB) })).toEqual({
          expectedIncomeTax: couple.y,
          wageTaxClassIV: couple.x,
          factor,
        })
      })

      it(`${couple.grossA} € / ${couple.grossB} €: annual Lohnsteuer in III/V, V/III, IV/IV and IV/IV with factor`, () => {
        const rows = couple.annualWageTax
        expect([annual(couple.grossA, 3), annual(couple.grossB, 5)]).toEqual([rows['III/V'].first, rows['III/V'].second])
        expect([annual(couple.grossA, 5), annual(couple.grossB, 3)]).toEqual([rows['V/III'].first, rows['V/III'].second])
        expect([annual(couple.grossA, 4), annual(couple.grossB, 4)]).toEqual([rows['IV/IV'].first, rows['IV/IV'].second])
        const withFactor = rows['IV/IV factor']
        if (factor !== null) expect([annual(couple.grossA, 4, factor), annual(couple.grossB, 4, factor)]).toEqual([withFactor.first, withFactor.second])
        // The calculator's last column: withheld minus the expected income tax Y.
        for (const row of Object.values(rows)) expect(row.difference).toBe(row.sum - couple.y)
      })
    }
  })
}

function fixtureRate(f: Fixture): number {
  return f.cases[0]!.zusatzbeitrag
}
