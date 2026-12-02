// The limits of the tariff and of the Solidaritätszuschlag, for every profile in every supported year.
//
// Most estimate tests sit in 2025 at a wage between 40.000 and 85.000 €. A wrong year table, a profile
// that reads another year's parameters or an off-by-one at a limit does not show there. Here every profile
// is steered to one euro below and above each limit — with the rental surplus as the lever, which moves the
// taxable income euro for euro. What the amounts are compared with:
//
// - § 32a Abs. 1 EStG (for a couple § 32a Abs. 5: twice the tax of the half): the tariff assertions compare the
//   estimate with `incomeTax()` of this same package, at the zone limits `zoneBoundaries()` of this package names.
//   They show that every profile applies the tariff of the right year at the right taxable income; they do not check
//   the tariff itself against the statute (the tariff is verified against the BMF in packages/tarif).
// - § 3 Abs. 3, § 4 SolZG: no Soli up to the exemption limit, then 11,9 % of what exceeds it, at most 5,5 %. The Soli
//   is recomputed here from these rates (`soliByStatute`), on the income tax the estimate returned.
//
// Independent of the package are only the Grundfreibetrag and the Soli exemption limits: they stand here as literals,
// not read from the tables of the tariff package, so a changed table of either has to fail this file.
import { describe, expect, it } from 'vitest'
import { incomeTax, zoneBoundaries, type IncomeTaxYear } from '../math/tarif'
import type { PersonProvision } from '../domains/provision'
import { estimateMarriedCouple } from './married-estimate'
import { taxEstimateCrossBorder, taxEstimateEmployee, taxEstimatePensioner, taxEstimateSelfEmployed, type TaxEstimate } from './tax-estimate'

type Spanne = Extract<TaxEstimate, { kind: 'spanne' }>

const YEARS: readonly IncomeTaxYear[] = [2022, 2023, 2024, 2025, 2026]

/** § 32a Abs. 1 Satz 2 Nr. 1 EStG per Veranlagungszeitraum. */
const GRUNDFREIBETRAG: Record<IncomeTaxYear, number> = { 2022: 10_347, 2023: 10_908, 2024: 11_784, 2025: 12_096, 2026: 12_348 }
/** § 3 Abs. 3 Satz 1 Nr. 2 SolZG per Veranlagungszeitraum (single; doubled for the splitting tariff, Nr. 1). */
const SOLI_FREIGRENZE: Record<IncomeTaxYear, number> = { 2022: 16_956, 2023: 17_543, 2024: 18_130, 2025: 19_950, 2026: 20_350 }

const PROVISION: PersonProvision = {
  pensionOwnEur: 0,
  pensionEmployerEur: 0,
  healthBasicEur: 2_400,
  healthWithSickPayEur: 0,
  careEur: 400,
  employerSubsidyEur: 0,
  otherEur: 0,
  reducedOtherCap: false,
}

interface Profile {
  readonly name: string
  /** How many persons share the tariff: 1 = Grundtarif, 2 = Splittingtarif. */
  readonly persons: 1 | 2
  readonly estimate: (year: number, rentalSurplusEur: number) => TaxEstimate
}

// Low incomes on purpose: the baseline lies below the Grundfreibetrag, so every limit is reached by adding rent.
const PROFILES: readonly Profile[] = [
  {
    name: 'single employee',
    persons: 1,
    estimate: (year, rentalSurplusEur) =>
      taxEstimateEmployee({ year, bruttoarbeitslohn: 9_000, lohnsteuer: 0, soliWithheldEur: 0, sozialversicherung: 1_800, commuterAllowance: 0, otherIncomeRelatedExpenses: 0, donations: 0, selfPaidKvPv: 0, rentalSurplusEur }),
  },
  {
    name: 'single pensioner',
    persons: 1,
    estimate: (year, rentalSurplusEur) => taxEstimatePensioner({ year, grossPensionEur: 9_600, taxablePensionEur: 7_000, donations: 0, selfPaidKvPv: 0, rentalSurplusEur }),
  },
  {
    name: 'single cross-border commuter',
    persons: 1,
    estimate: (year, rentalSurplusEur) =>
      taxEstimateCrossBorder({ year, wageEur: 9_000, withholdingTaxEur: 0, retirementProvisionEur: 900, otherProvisionEur: 200, healthInsuranceEur: 2_400, commuterAllowance: 0, donations: 0, rentalSurplusEur }),
  },
  {
    name: 'single self-employed person',
    persons: 1,
    estimate: (year, rentalSurplusEur) => taxEstimateSelfEmployed({ year, business: { selfEmployedEur: 9_000, tradeEur: 0 }, provision: PROVISION, donations: 0, rentalSurplusEur }),
  },
  {
    name: 'married couple, joint assessment',
    persons: 2,
    estimate: (year, rentalSurplus) =>
      estimateMarriedCouple({
        year,
        a: { kind: 'employee', grossWage: 9_000, wageTax: 0, socialSecurity: 1_800, commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 0 },
        b: null,
        children: 0,
        childBenefit: 0,
        rentalSurplus,
        donations: 0,
      }),
  },
]

function spanne(estimate: TaxEstimate): Spanne {
  if (estimate.kind !== 'spanne') throw new Error(`expected a range, got ${estimate.kind}`)
  return estimate
}

/** The tariff the profile is assessed with: § 32a Abs. 1 EStG, or Abs. 5 for the couple. */
function tariff(profile: Profile, taxableIncome: number, year: IncomeTaxYear): number {
  return profile.persons * incomeTax(Math.floor(taxableIncome / profile.persons), year)
}

/** The estimate of the profile whose upper taxable income is exactly `target`. */
function at(profile: Profile, year: IncomeTaxYear, target: number): Spanne {
  const baseline = spanne(profile.estimate(year, 0)).taxableIncome.to
  const steered = spanne(profile.estimate(year, target - baseline))
  expect(steered.taxableIncome.to).toBe(target)
  return steered
}

/** The lowest taxable income of one person whose tariff tax exceeds `limit` (found on the tariff, not on the estimate). */
function firstIncomeWithTaxAbove(limit: number, year: IncomeTaxYear): number {
  let low = 0
  let high = 1_000_000
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (incomeTax(middle, year) > limit) high = middle
    else low = middle
  }
  return high
}

/** § 4 Satz 1 and 2 SolZG in cents, rounded down (§ 4 Satz 3 lets fractions of a cent drop). */
function soliByStatute(tax: number, exemptionLimit: number): number {
  if (tax <= exemptionLimit) return 0
  const cents = Math.min(Math.floor(tax * 5.5), Math.floor((tax - exemptionLimit) * 11.9))
  return cents / 100
}

describe.each(PROFILES)('limits of the tariff — $name', (profile) => {
  describe.each(YEARS)('%i', (year) => {
    const persons = profile.persons

    it('starts below the Grundfreibetrag, so each limit is reached by adding rent', () => {
      const baseline = spanne(profile.estimate(year, 0))
      expect(baseline.taxableIncome.to).toBeLessThan(GRUNDFREIBETRAG[year])
      expect(baseline.incomeTax).toEqual({ from: 0, to: 0 })
    })

    it('owes no tax up to the Grundfreibetrag and the first euro eight euros above it', () => {
      // Zone 2 starts at 14 % (§ 32a Abs. 1 Satz 2 Nr. 2: (… · y + 1.400) · y): 7 € above → 0,98 €, 8 € above → 1,12 €.
      const free = GRUNDFREIBETRAG[year] * persons
      expect(at(profile, year, free).incomeTax.to).toBe(0)
      expect(at(profile, year, free + 7 * persons).incomeTax.to).toBe(0)
      expect(at(profile, year, free + 8 * persons).incomeTax.to).toBe(persons)
    })

    it.each(zoneBoundaries(year).flatMap((limit) => [limit - 1, limit, limit + 1]))('applies the tariff at %i € per person', (perPerson) => {
      const target = perPerson * persons
      const estimate = at(profile, year, target)
      expect(estimate.incomeTax.to).toBe(tariff(profile, target, year))
      expect(estimate.incomeTax.from).toBe(tariff(profile, estimate.taxableIncome.from, year))
    })

    it.each([120_000, 200_000, 280_000, 600_000])('applies the tariff at a high income of %i € per person', (perPerson) => {
      const target = perPerson * persons
      expect(at(profile, year, target).incomeTax.to).toBe(tariff(profile, target, year))
    })

    it('charges no Soli up to the exemption limit and 11,9 % of the excess right above it', () => {
      const limit = SOLI_FREIGRENZE[year] * persons
      const firstAbove = firstIncomeWithTaxAbove(SOLI_FREIGRENZE[year], year) * persons

      const below = at(profile, year, firstAbove - persons)
      expect(below.incomeTax.to).toBeLessThanOrEqual(limit)
      expect(below.solidaritaetszuschlag.to).toBe(0)

      const above = at(profile, year, firstAbove)
      expect(above.incomeTax.to).toBeGreaterThan(limit)
      expect(above.solidaritaetszuschlag.to).toBe(soliByStatute(above.incomeTax.to, limit))
      expect(above.solidaritaetszuschlag.to).toBeGreaterThan(0)
      expect(above.solidaritaetszuschlag.to).toBeLessThan(above.incomeTax.to * 0.055)
    })

    it('charges the full 5,5 % once the Milderungszone is left', () => {
      const estimate = at(profile, year, 250_000 * persons)
      expect(estimate.solidaritaetszuschlag.to).toBe(Math.floor(estimate.incomeTax.to * 5.5) / 100)
      expect(estimate.solidaritaetszuschlag.to).toBe(soliByStatute(estimate.incomeTax.to, SOLI_FREIGRENZE[year] * persons))
    })
  })
})

// The Soli carries cents. The single estimate rounded its result to cents only with a business or capital
// income; with a plain wage above the Soli limit the result came out as 702.6300000000001.
describe('the result is an amount in whole cents', () => {
  it('for a single employee whose Soli carries cents', () => {
    const estimate = spanne(
      taxEstimateEmployee({ year: 2024, bruttoarbeitslohn: 250_000, lohnsteuer: 88_000, soliWithheldEur: 4_840, sozialversicherung: 17_000, commuterAllowance: 0, otherIncomeRelatedExpenses: 0, donations: 0, selfPaidKvPv: 0 }),
    )
    expect(estimate.solidaritaetszuschlag).toEqual({ from: 4795.5, to: 4803.37 })
    // Credited 88.000 + 4.840; owed 87.334 + 4.803,37 at one end and 87.191 + 4.795,50 at the other.
    expect(estimate.result).toEqual({ from: 702.63, to: 853.5 })
  })

  it.each(PROFILES)('for $name at a high income in every year', (profile) => {
    for (const year of YEARS) {
      const { result } = at(profile, year, 250_000 * profile.persons)
      expect(Math.round(result.from * 100) / 100).toBe(result.from)
      expect(Math.round(result.to * 100) / 100).toBe(result.to)
    }
  })
})
