// Relations that hold for every profile whatever the figures are (fast-check). A single example fixes one
// amount; a relation fixes how the amounts move together, over the whole range of incomes and years:
//
// - more income never lowers the tax;
// - a rental surplus of x raises the taxable income by exactly x (§ 2 Abs. 3 EStG);
// - capital income above the Sparer-Pauschbetrag bears 25 % on top of the tariff and leaves the taxable income
//   alone (§ 32d Abs. 1, § 2 Abs. 5b EStG);
// - tax withheld is credited euro for euro (§ 36 Abs. 2 Nr. 2 EStG);
// - the couple's tax is the splitting tariff and never above the single tariff on the same income (§ 32a Abs. 5 EStG).
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { incomeTax, TAX_YEARS } from '../math/tarif'
import type { PersonProvision } from '../domains/provision'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'
import {
  taxEstimateCrossBorder,
  taxEstimateEmployee,
  taxEstimatePensioner,
  taxEstimateSelfEmployed,
  type CrossBorderEstimateInput,
  type EmployeeEstimateInput,
  type PensionerEstimateInput,
  type SelfEmployedEstimateInput,
  type TaxEstimate,
} from './tax-estimate'

const SETTINGS = { seed: 20261202, numRuns: 500 } as const
const euros = (max: number, min = 0) => fc.integer({ min, max })
const year = fc.constantFrom(...Object.keys(TAX_YEARS).map(Number))

type Spanne = Extract<TaxEstimate, { kind: 'spanne' }>

function spanne(estimate: TaxEstimate | ReturnType<typeof estimateMarriedCouple>): Spanne {
  if (estimate.kind !== 'spanne') throw new Error(`expected a range, got ${estimate.kind}`)
  return estimate
}

/** A range in whole cents: the amounts carry cents, and adding euros to them in floating point is not exact. */
function cents(range: { readonly from: number; readonly to: number }) {
  return { from: Math.round(range.from * 100), to: Math.round(range.to * 100) }
}

/** Every number anywhere in the result, with its path, so a NaN deep inside is named. */
function numbers(value: unknown, path = 'result'): [string, number][] {
  if (typeof value === 'number') return [[path, value]]
  if (value === null || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, v]) => numbers(v, `${path}.${key}`))
}

const provision: fc.Arbitrary<PersonProvision> = fc.record({
  pensionOwnEur: euros(30_000),
  pensionEmployerEur: fc.constant(0),
  healthBasicEur: euros(12_000),
  healthWithSickPayEur: fc.constant(0),
  careEur: euros(2_000),
  employerSubsidyEur: fc.constant(0),
  otherEur: euros(5_000),
  reducedOtherCap: fc.boolean(),
})

// The figures of each profile without donations, health expenses and children: those depend on the income
// themselves (§ 10b: 20 % of the Gesamtbetrag der Einkünfte; § 33 Abs. 3; § 31), which the relations below rule out.
const employee: fc.Arbitrary<EmployeeEstimateInput> = fc.record({
  year,
  bruttoarbeitslohn: euros(400_000),
  lohnsteuer: euros(150_000),
  soliWithheldEur: euros(8_000),
  sozialversicherung: euros(30_000),
  commuterAllowance: euros(8_000),
  otherIncomeRelatedExpenses: euros(8_000),
  donations: fc.constant(0),
  selfPaidKvPv: euros(8_000),
})

const crossBorder: fc.Arbitrary<CrossBorderEstimateInput> = fc.record({
  year,
  wageEur: euros(400_000),
  withholdingTaxEur: euros(18_000),
  retirementProvisionEur: euros(30_000),
  otherProvisionEur: euros(6_000),
  healthInsuranceEur: euros(10_000),
  commuterAllowance: euros(8_000),
  donations: fc.constant(0),
})

const pensioner: fc.Arbitrary<PensionerEstimateInput> = fc
  .record({ year, grossPensionEur: euros(120_000), share: fc.integer({ min: 50, max: 100 }), selfPaidKvPv: euros(6_000), privatelyInsured: fc.boolean() })
  .map(({ share, ...p }) => ({ ...p, taxablePensionEur: Math.floor((p.grossPensionEur * share) / 100), donations: 0 }))

const selfEmployed: fc.Arbitrary<SelfEmployedEstimateInput> = fc.record({
  year,
  business: fc.record({ selfEmployedEur: euros(400_000), tradeEur: fc.constant(0) }),
  provision,
  donations: fc.constant(0),
})

const married: fc.Arbitrary<MarriedEstimateInput> = fc.record({
  year,
  a: fc.record({
    kind: fc.constant('employee' as const),
    grossWage: euros(400_000),
    wageTax: euros(150_000),
    socialSecurity: euros(30_000),
    commuteAllowance: euros(8_000),
    selfPaidHealthCare: euros(8_000),
    soliWithheldEur: euros(8_000),
  }),
  b: fc.option(
    fc.record({
      kind: fc.constant('employee' as const),
      grossWage: euros(400_000),
      wageTax: euros(150_000),
      socialSecurity: euros(30_000),
      commuteAllowance: euros(8_000),
      selfPaidHealthCare: euros(8_000),
      soliWithheldEur: euros(8_000),
    }),
    { nil: null },
  ),
  children: fc.constant(0),
  childBenefit: fc.constant(0),
  rentalSurplus: fc.constant(0),
  donations: fc.constant(0),
})

/** One profile as the relations see it: its figures, its estimate, and how to change one thing about it. */
interface Profile<I> {
  readonly name: string
  readonly persons: 1 | 2
  readonly input: fc.Arbitrary<I>
  readonly estimate: (input: I) => Spanne
  /** The same person with `eur` more of the income the profile lives on. */
  readonly withMoreIncome: (input: I, eur: number) => I
  readonly withRent: (input: I, eur: number) => I
  /** Capital income after the Sparer-Pauschbetrag that no bank has taxed. */
  readonly withUntaxedCapital: (input: I, eur: number) => I
}

function profile<I>(p: Profile<I>): Profile<unknown> {
  return p as unknown as Profile<unknown>
}

const PROFILES: readonly Profile<unknown>[] = [
  profile<EmployeeEstimateInput>({
    name: 'single employee',
    persons: 1,
    input: employee,
    estimate: (i) => spanne(taxEstimateEmployee(i)),
    withMoreIncome: (i, eur) => ({ ...i, bruttoarbeitslohn: i.bruttoarbeitslohn + eur }),
    withRent: (i, rentalSurplusEur) => ({ ...i, rentalSurplusEur }),
    withUntaxedCapital: (i, incomeEur) => ({ ...i, capital: { incomeEur, withheldEur: 0, churchTaxWithheldEur: 0 } }),
  }),
  profile<PensionerEstimateInput>({
    name: 'single pensioner',
    persons: 1,
    input: pensioner,
    estimate: (i) => spanne(taxEstimatePensioner(i)),
    // A higher taxable share of the same pension: the contributions measured on the gross pension stay.
    withMoreIncome: (i, eur) => ({ ...i, taxablePensionEur: i.taxablePensionEur + eur }),
    withRent: (i, rentalSurplusEur) => ({ ...i, rentalSurplusEur }),
    withUntaxedCapital: (i, incomeEur) => ({ ...i, capital: { incomeEur, withheldEur: 0, churchTaxWithheldEur: 0 } }),
  }),
  profile<CrossBorderEstimateInput>({
    name: 'single cross-border commuter',
    persons: 1,
    input: crossBorder,
    estimate: (i) => spanne(taxEstimateCrossBorder(i)),
    withMoreIncome: (i, eur) => ({ ...i, wageEur: i.wageEur + eur }),
    withRent: (i, rentalSurplusEur) => ({ ...i, rentalSurplusEur }),
    withUntaxedCapital: (i, incomeEur) => ({ ...i, capital: { incomeEur, withheldEur: 0, churchTaxWithheldEur: 0 } }),
  }),
  profile<SelfEmployedEstimateInput>({
    name: 'single self-employed person',
    persons: 1,
    input: selfEmployed,
    estimate: (i) => spanne(taxEstimateSelfEmployed(i)),
    withMoreIncome: (i, eur) => ({ ...i, business: { ...i.business, selfEmployedEur: (i.business.selfEmployedEur ?? 0) + eur } }),
    withRent: (i, rentalSurplusEur) => ({ ...i, rentalSurplusEur }),
    withUntaxedCapital: (i, incomeEur) => ({ ...i, capital: { incomeEur, withheldEur: 0, churchTaxWithheldEur: 0 } }),
  }),
  profile<MarriedEstimateInput>({
    name: 'married couple, joint assessment',
    persons: 2,
    input: married,
    estimate: (i) => spanne(estimateMarriedCouple(i)),
    withMoreIncome: (i, eur) => (i.a.kind === 'employee' ? { ...i, a: { ...i.a, grossWage: i.a.grossWage + eur } } : i),
    withRent: (i, rentalSurplus) => ({ ...i, rentalSurplus }),
    withUntaxedCapital: (i, capitalIncomeEur) => ({ ...i, capitalIncomeEur, capitalTaxWithheldEur: 0 }),
  }),
]

describe.each(PROFILES)('relations of the estimate — $name', (p) => {
  it('every amount is finite, no tax is negative, every range is ordered', () => {
    fc.assert(
      fc.property(p.input, (input) => {
        const result = p.estimate(input)
        expect(numbers(result).filter(([, n]) => !Number.isFinite(n))).toEqual([])
        for (const range of [result.taxableIncome, result.incomeTax, result.solidaritaetszuschlag, result.result, result.provision]) {
          expect(range.from).toBeLessThanOrEqual(range.to)
        }
        expect(result.taxableIncome.from).toBeGreaterThanOrEqual(0)
        expect(result.incomeTax.from).toBeGreaterThanOrEqual(0)
        expect(result.solidaritaetszuschlag.from).toBeGreaterThanOrEqual(0)
      }),
      SETTINGS,
    )
  })

  it('the tax is the tariff at the taxable income, at both ends of the range', () => {
    fc.assert(
      fc.property(p.input, (input) => {
        const result = p.estimate(input)
        const tariff = (taxableIncome: number) => p.persons * incomeTax(Math.floor(taxableIncome / p.persons), (input as { year: number }).year)
        expect(result.incomeTax).toEqual({ from: tariff(result.taxableIncome.from), to: tariff(result.taxableIncome.to) })
      }),
      SETTINGS,
    )
  })

  it('more income, all else equal, never lowers the taxable income or the tax', () => {
    fc.assert(
      fc.property(p.input, euros(200_000), (input, raise) => {
        const before = p.estimate(input)
        const after = p.estimate(p.withMoreIncome(input, raise))
        expect(after.taxableIncome.from).toBeGreaterThanOrEqual(before.taxableIncome.from)
        expect(after.taxableIncome.to).toBeGreaterThanOrEqual(before.taxableIncome.to)
        expect(after.incomeTax.from).toBeGreaterThanOrEqual(before.incomeTax.from)
        expect(after.incomeTax.to).toBeGreaterThanOrEqual(before.incomeTax.to)
        expect(after.solidaritaetszuschlag.to).toBeGreaterThanOrEqual(before.solidaritaetszuschlag.to)
      }),
      SETTINGS,
    )
  })

  it('a rental surplus raises the taxable income by exactly its amount once there is taxable income', () => {
    fc.assert(
      fc.property(p.input, euros(150_000), (input, surplus) => {
        const before = p.estimate(input)
        fc.pre(before.taxableIncome.from > 0)
        const after = p.estimate(p.withRent(input, surplus))
        expect(after.taxableIncome).toEqual({ from: before.taxableIncome.from + surplus, to: before.taxableIncome.to + surplus })
        expect(after.breakdown?.rentalSurplusEur ?? 0).toBe(surplus)
      }),
      SETTINGS,
    )
  })

  it('a rental loss never raises the taxable income or the tax', () => {
    fc.assert(
      fc.property(p.input, euros(80_000, 1), (input, loss) => {
        const before = p.estimate(input)
        const after = p.estimate(p.withRent(input, -loss))
        expect(after.taxableIncome.to).toBeLessThanOrEqual(before.taxableIncome.to)
        expect(after.taxableIncome.from).toBeGreaterThanOrEqual(0)
        expect(after.incomeTax.to).toBeLessThanOrEqual(before.incomeTax.to)
      }),
      SETTINGS,
    )
  })

  it('untaxed capital income bears a quarter on top of the tariff and leaves the taxable income alone', () => {
    fc.assert(
      fc.property(p.input, euros(200_000, 1), (input, capital) => {
        const before = p.estimate(input)
        const after = p.estimate(p.withUntaxedCapital(input, capital))
        const flatTax = Math.floor(capital / 4)
        expect(after.taxableIncome).toEqual(before.taxableIncome)
        expect(after.incomeTax).toEqual({ from: before.incomeTax.from + flatTax, to: before.incomeTax.to + flatTax })
        expect(after.breakdown?.capitalFlatTaxEur ?? 0).toBe(flatTax)
        // Nothing was withheld on it, so the whole flat tax and its Soli come off the result.
        expect(before.result.to - after.result.to).toBeGreaterThanOrEqual(flatTax)
      }),
      SETTINGS,
    )
  })
})

describe('relations of the estimate — what was withheld', () => {
  it('a euro more wage tax withheld is a euro more refund (single employee)', () => {
    fc.assert(
      fc.property(employee, euros(50_000), (input, more) => {
        const before = spanne(taxEstimateEmployee(input))
        const after = spanne(taxEstimateEmployee({ ...input, lohnsteuer: input.lohnsteuer + more }))
        expect(after.incomeTax).toEqual(before.incomeTax)
        expect(cents(after.result)).toEqual(cents({ from: before.result.from + more, to: before.result.to + more }))
        expect(after.anrechnung).toBe(before.anrechnung + more)
      }),
      SETTINGS,
    )
  })

  it('a euro more wage tax withheld is a euro more refund (couple)', () => {
    fc.assert(
      fc.property(married, euros(50_000), (input, more) => {
        fc.pre(input.a.kind === 'employee')
        if (input.a.kind !== 'employee') return
        const before = spanne(estimateMarriedCouple(input))
        const after = spanne(estimateMarriedCouple({ ...input, a: { ...input.a, wageTax: input.a.wageTax + more } }))
        expect(after.incomeTax).toEqual(before.incomeTax)
        expect(cents(after.result)).toEqual(cents({ from: before.result.from + more, to: before.result.to + more }))
      }),
      SETTINGS,
    )
  })

  it('Swiss withholding tax is credited euro for euro (cross-border commuter)', () => {
    fc.assert(
      fc.property(crossBorder, euros(5_000), (input, more) => {
        const before = spanne(taxEstimateCrossBorder(input))
        const after = spanne(taxEstimateCrossBorder({ ...input, withholdingTaxEur: input.withholdingTaxEur + more }))
        expect(after.incomeTax).toEqual(before.incomeTax)
        expect(cents(after.result)).toEqual(cents({ from: before.result.from + more, to: before.result.to + more }))
      }),
      SETTINGS,
    )
  })
})

describe('relations of the estimate — splitting', () => {
  it('a spouse without income never makes the tax higher than the single tariff on the same wage', () => {
    fc.assert(
      fc.property(employee, (input) => {
        const single = spanne(taxEstimateEmployee({ ...input, otherIncomeRelatedExpenses: 0 }))
        const couple = spanne(
          estimateMarriedCouple({
            year: input.year,
            a: {
              kind: 'employee',
              grossWage: input.bruttoarbeitslohn,
              wageTax: input.lohnsteuer,
              socialSecurity: input.sozialversicherung,
              commuteAllowance: input.commuterAllowance,
              selfPaidHealthCare: input.selfPaidKvPv,
              soliWithheldEur: input.soliWithheldEur ?? 0,
            },
            b: null,
            children: 0,
            childBenefit: 0,
            rentalSurplus: 0,
            donations: 0,
          }),
        )
        expect(couple.incomeTax.to).toBeLessThanOrEqual(single.incomeTax.to)
        expect(couple.incomeTax.from).toBeLessThanOrEqual(single.incomeTax.from)
      }),
      SETTINGS,
    )
  })
})
