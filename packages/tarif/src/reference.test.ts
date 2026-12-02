// The income tax formula against official BMF values, and structural rules that would have caught
// the 2023 coefficient error (zones 2 and 3 used the 2021 values) immediately.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { incomeTax, progressionClause, progressionClauseTax, soliExemptionLimits, solidaritySurcharge, splittingTariff, zoneBoundaries } from './tarif'
import { TAX_YEARS, type IncomeTaxYear } from './tax-years'

const here = path.dirname(fileURLToPath(import.meta.url))
const YEARS = Object.keys(TAX_YEARS).map(Number) as IncomeTaxYear[]

interface ReferenceCase {
  readonly zvE: number
  readonly splitting: boolean
  readonly incomeTax: number
  readonly soli: number
}
interface ReferenceFixture {
  readonly source: string
  readonly url: string
  readonly retrieved: string
  readonly year: IncomeTaxYear
  readonly cases: readonly ReferenceCase[]
}

const fixture = (year: IncomeTaxYear): ReferenceFixture =>
  JSON.parse(readFileSync(path.join(here, '__fixtures__', `bmf-reference.${year}.json`), 'utf8')) as ReferenceFixture

describe('6A — tarifliche Einkommensteuer gegen den BMF-Rechner', () => {
  for (const year of YEARS) {
    const ref = fixture(year)

    it(`${year}: the fixture names its source and retrieval date`, () => {
      expect(ref.source).toMatch(/BMF/)
      expect(ref.url).toMatch(/^https:\/\/www\.bmf-steuerrechner\.de\//)
      expect(ref.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(ref.cases.length).toBeGreaterThanOrEqual(20)
    })

    it(`${year}: every Grundtarif value matches to the euro`, () => {
      const wrong = ref.cases
        .filter((c) => !c.splitting)
        .map((c) => ({ zvE: c.zvE, bmf: c.incomeTax, core: incomeTax(c.zvE, year) }))
        .filter((c) => c.bmf !== c.core)
      expect(wrong).toEqual([])
    })

    it(`${year}: every Splittingtarif value matches to the euro`, () => {
      const wrong = ref.cases
        .filter((c) => c.splitting)
        .map((c) => ({ zvE: c.zvE, bmf: c.incomeTax, core: splittingTariff(c.zvE / 2, c.zvE / 2, year) }))
        .filter((c) => c.bmf !== c.core)
      expect(wrong).toEqual([])
    })

    // The Soli keeps its cents as the BMF does (§ 4 SolZG): every case matches to the cent, Freigrenze and
    // Milderungszone included.
    it(`${year}: the Solidaritätszuschlag matches to the cent (Freigrenze and Milderungszone)`, () => {
      const limits = soliExemptionLimits(year)
      const wrong = ref.cases
        .map((c) => ({ zvE: c.zvE, bmf: c.soli, core: solidaritySurcharge(c.incomeTax, c.splitting ? limits.joint : limits.single) }))
        .filter((c) => Math.round(c.bmf * 100) !== Math.round(c.core * 100))
      expect(wrong).toEqual([])
    })
  }
})

// The extra points the sourced tests elsewhere in the core cite (bmf-points.<year>.json, same method and format,
// `fetch-bmf-ekst.mjs --points`). Each one is checked against the core here, so a test that cites one compares with BMF.
describe('6A — BMF points cited by the sourced tests', () => {
  const pointYears = readdirSync(path.join(here, '__fixtures__'))
    .map((f) => /^bmf-points\.(\d{4})\.json$/.exec(f)?.[1])
    .filter((y): y is string => y !== undefined)
    .map(Number) as IncomeTaxYear[]

  it('there is at least the 2025 points file', () => {
    expect(pointYears).toContain(2025)
  })

  for (const year of pointYears) {
    const ref = JSON.parse(readFileSync(path.join(here, '__fixtures__', `bmf-points.${year}.json`), 'utf8')) as ReferenceFixture
    it(`${year}: the points name their source, and every tariff value and Soli matches`, () => {
      expect(ref.source).toMatch(/BMF/)
      expect(ref.url).toMatch(/^https:\/\/www\.bmf-steuerrechner\.de\//)
      expect(ref.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      const limits = soliExemptionLimits(year)
      const wrong = ref.cases
        .map((c) => ({
          zvE: c.zvE,
          splitting: c.splitting,
          bmf: { tax: c.incomeTax, soliCents: Math.round(c.soli * 100) },
          core: {
            tax: c.splitting ? splittingTariff(c.zvE / 2, c.zvE / 2, year) : incomeTax(c.zvE, year),
            soliCents: Math.round(solidaritySurcharge(c.incomeTax, c.splitting ? limits.joint : limits.single) * 100),
          },
        }))
        .filter((c) => c.bmf.tax !== c.core.tax || c.bmf.soliCents !== c.core.soliCents)
      expect(wrong).toEqual([])
    })
  }
})

// § 32b EStG by the method of H 32b EStH 2024 "Allgemeines" (Fälle A and B,
// https://esth.bundesfinanzministerium.de/esth/2024/A-Einkommensteuergesetz/IV-Tarif-31-34b/Paragraf-32b/inhalt.html,
// retrieved 2026-12-01): the tariff tax on zvE plus or minus the benefits gives the average rate, which is applied to
// the zvE. The example does not state its tariff year, so its steps are repeated with BMF 2025 values
// (bmf-points.2025.json); the rates are shown to four decimals as in the example.
describe('6C — Progressionsvorbehalt (§ 32b EStG), H 32b method on BMF values 2025', () => {
  it('Fall A: zvE 40.000 €, Arbeitslosengeld 10.000 €, joint', () => {
    // BMF splitting tax on 50.000 € = 5.854 €; rate 11,7080 %; 40.000 × 11,7080 % = 4.683,20 → 4.683 €.
    expect(progressionClauseTax(40_000, 10_000, 2025, true)).toBe(4_683)
  })

  it('a single person: zvE 69.000 €, benefits 8.000 €', () => {
    // BMF Grundtarif tax on 77.000 € = 21.428 €; 69.000 × 21.428 / 77.000 = 19.201,71 → 19.201 €.
    expect(progressionClauseTax(69_000, 8_000, 2025)).toBe(19_201)
  })

  // Negative Progressionsvorbehalt: repaid benefits reduce the zvE for the rate (§ 32b Abs. 2 Satz 1 EStG: „vermehrt
  // oder vermindert“; R 32b Abs. 3 Satz 2 EStR, also when the repayment exceeds what was received in the year).
  it('Fall B: zvE 40.000 €, Arbeitslosengeld 3.000 € repaid, joint', () => {
    // BMF splitting tax on 37.000 € = 2.540 €; rate 6,8649 %; 40.000 × 2.540 / 37.000 = 2.745,95 → 2.745 €.
    expect(progressionClauseTax(40_000, -3_000, 2025, true)).toBe(2_745)
  })

  it('the special rate does not go below 0 % (H 32b „Ausländische Verluste“, BFH 25.05.1970)', () => {
    // zvE 10.000 €, 15.000 € repaid: the zvE for the rate is −5.000 €, the rate 0 %, the tax 0 €.
    expect(progressionClauseTax(10_000, -15_000, 2025)).toBe(0)
    expect(progressionClauseTax(10_000, -10_000, 2025, true)).toBe(0)
  })
})

// The same Fälle A and B with the tariff values the example itself prints (EStH 2024, H 32b „Allgemeines“, URL and
// retrieval date above): Splittingtarif 6.046 € on 50.000 € and 2.706 € on 37.000 €. A value the example does not
// print is an error, never a guess.
describe('§ 32b EStG against the EStH 2024 worked example (H 32b, Fälle A and B)', () => {
  const S = (z: number): number => {
    const printed: Readonly<Record<number, number>> = { 50_000: 6_046, 37_000: 2_706 }
    const v = printed[z]
    if (v === undefined) throw new Error(`H 32b: the example prints no tax for ${z} €`)
    return v
  }
  it('Fall A: Arbeitslosengeld 10.000 €, rate 12,0920 %, tax 4.836 €', () => {
    expect(progressionClause(S, 40_000, 10_000)).toBe(4_836)
  })
  it('Fall B: 3.000 € repaid, rate 7,3135 %, tax 2.925 €', () => {
    expect(progressionClause(S, 40_000, -3_000)).toBe(2_925)
  })
})

/** Continuous formula value without the final rounding, to see jumps that rounding would hide. */
function rawTariff(zvE: number, year: IncomeTaxYear): number {
  const c = TAX_YEARS[year]
  if (zvE <= c.basicAllowance) return 0
  if (zvE <= c.zone2Upper) {
    const y = (zvE - c.basicAllowance) / 10000
    return (c.zone2C1 * y + c.zone2C2) * y
  }
  if (zvE <= c.zone3Upper) {
    const z = (zvE - c.zone2Upper) / 10000
    return (c.zone3C1 * z + c.zone3C2) * z + c.zone3Const
  }
  if (zvE <= c.zone4Upper) return c.zone4Rate * zvE - c.zone4Sub
  return c.zone5Rate * zvE - c.zone5Sub
}

describe('6B — Strukturtests des Tarifs', () => {
  for (const year of YEARS) {
    it(`${year}: the formula is continuous at every zone boundary (jump < 1 €)`, () => {
      const c = TAX_YEARS[year]
      for (const boundary of [c.basicAllowance, ...zoneBoundaries(year)]) {
        const jump = Math.abs(rawTariff(boundary + 1, year) - rawTariff(boundary, year))
        // One euro more income raises the tax by at most the top marginal rate.
        expect(jump, `${year} at ${boundary}`).toBeLessThan(1)
      }
    })

    it(`${year}: more income never means less tax`, () => {
      let previous = 0
      for (let zvE = 0; zvE <= 320_000; zvE += 37) {
        const tax = incomeTax(zvE, year)
        expect(tax, `${year} at ${zvE}`).toBeGreaterThanOrEqual(previous)
        previous = tax
      }
    })
  }
})
