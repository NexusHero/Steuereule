// Checks that tie the core to the tariff package: the church tax on the BMF income tax, the filing
// deadlines of the tax-year parameters and that every parameter is read somewhere (#450 Teil 6B/6F).
// The tariff values themselves are tested in packages/tarif.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { GERMAN_STATES, publicHolidays } from '../common/public-holidays'
import { churchTaxOnIncome } from '../domains/church-tax'
import { SUPPORTED_TAX_YEARS, incomeTax } from './tarif'
import { getTaxYearParameters } from './tax-parameters'

const here = path.dirname(fileURLToPath(import.meta.url))
const YEARS = SUPPORTED_TAX_YEARS
// Taxable incomes across all zones; the tariff itself is verified against the BMF in packages/tarif.
const INCOMES = [10_000, 15_000, 25_000, 40_000, 62_810, 90_000, 150_000, 280_000, 1_000_000]

// 6F: the BMF form has no church tax (only its wage tax calculator does), so the reference is the BMF-verified
// income tax with the officially published rate and Kappung of the Land.
describe('6F — Kirchensteuer auf die BMF-Einkommensteuer', () => {
  const ev = { kind: 'member', church: 'EV' } as const
  for (const year of YEARS) {
    it(`${year}: Berlin 9 % with the 3 % cap, Bayern 8 % without a cap, rounded down to the euro`, () => {
      for (const c of INCOMES.map((zvE) => ({ zvE, incomeTax: incomeTax(zvE, year) }))) {
        const at = (state: 'BE' | 'BY') =>
          churchTaxOnIncome({ year, membership: ev, state, postalCode: null, basis: { from: c.incomeTax, to: c.incomeTax }, zvE: { from: c.zvE, to: c.zvE } })
        expect(at('BE'), `${year} BE ${c.zvE}`).toMatchObject({ due: { to: Math.min(Math.floor(c.incomeTax * 0.09), Math.floor(c.zvE * 0.03)) } })
        expect(at('BY'), `${year} BY ${c.zvE}`).toMatchObject({ due: { to: Math.floor(c.incomeTax * 0.08) } })
      }
    })
  }
})

const federalHolidays = (year: number): ReadonlySet<string> => {
  const sets = GERMAN_STATES.map((state) => new Set(publicHolidays(year, state)))
  return new Set([...sets[0]!].filter((day) => sets.every((s) => s.has(day))))
}

describe('6B — Fristen', () => {
  for (const year of YEARS) {
    it(`${year}: no filing deadline falls on a weekend or a nationwide public holiday (§ 108 Abs. 3 AO)`, () => {
      const { standardFilingDeadline, voluntaryFilingDeadline } = getTaxYearParameters(year).deadlines
      for (const deadline of [standardFilingDeadline, voluntaryFilingDeadline]) {
        const day = new Date(`${deadline}T00:00:00Z`).getUTCDay()
        expect([0, 6], `${year}: ${deadline}`).not.toContain(day)
        expect(federalHolidays(Number(deadline.slice(0, 4))).has(deadline), `${year}: ${deadline} is a holiday`).toBe(false)
      }
    })
  }
})

/**
 * 6B — every parameter is used somewhere in the calculation, or listed here with the reason it is
 * not (finds e.g. a § 24b relief that is stored but never applied).
 */
const UNUSED_ON_PURPOSE: Readonly<Record<string, string>> = {
  tariff: 'Spiegel von TAX_YEARS; incomeTax() liest die Koeffizienten direkt aus tarif.ts',
  annualBenefitEur: 'abgeleitet (12 × monthlyBenefitEur); gerechnet wird monatsgenau',
  childAllowanceOnlyEur: 'Bestandteil von childAllowanceTotalEur, das gerechnet wird',
  beaAllowanceEur: 'Bestandteil von childAllowanceTotalEur, das gerechnet wird',
  maxOtherProvisionSingleEur: 'gleich maxOtherProvisionEur (2.800 €), das die Grenzgänger-Schätzung liest',
  maxOtherProvisionEmployeeEur: 'Vereinfachung: Angestellte rechnen die Vorsorge über den absetzbaren SV-Anteil (91–93 %), ohne Höchstbetrag 1.900 €',
  churchTaxReductionShare: 'steckt in der exakten Formel des § 32d Abs. 1 Satz 4 EStG, ESt = e / (4 + k) (flatRateTaxWithChurchTax)',
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sourceFiles(full)
    return entry.name.endsWith('.ts') && !/\.(test|bench)\.ts$/.test(entry.name) && entry.name !== 'tax-parameters.ts' ? [full] : []
  })
}

describe('6B — jeder Parameter wird verwendet', () => {
  it('every TaxYearParameters field is read outside tax-parameters.ts, or is a documented exception', () => {
    const roots = [path.join(here, '..'), path.join(here, '../../../tarif/src'), path.join(here, '../../../../apps/api/src')]
    const code = roots.flatMap(sourceFiles).map((f) => readFileSync(f, 'utf8')).join('\n')
    const params = getTaxYearParameters(2025) as unknown as Record<string, unknown>
    const leafKeys = (obj: Record<string, unknown>): string[] =>
      Object.entries(obj).flatMap(([key, value]) =>
        value !== null && typeof value === 'object' && !Array.isArray(value) && key !== 'tariff' && key !== 'soliLimits' && key !== 'rates'
          ? leafKeys(value as Record<string, unknown>)
          : [key],
      )
    const unused = leafKeys(params).filter((key) => key !== 'year' && !UNUSED_ON_PURPOSE[key] && !new RegExp(`\\.${key}\\b`).test(code))
    expect(unused).toEqual([])
  })
})

describe('§ 51a EStG — church tax on the estimate, properties', () => {
  const year = fc.constantFrom(...YEARS)
  const SETTINGS = { seed: 20261201, numRuns: 2_000 } as const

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
