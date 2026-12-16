import { centsFromEuro } from '../common/cents'
// Parts of the couple's estimate the mutation report of 2026-12-02 showed as untested: the provision of a
// spouse working in Switzerland, the children bracket of the zumutbare Belastung, what the estimate reports
// about a business, and the church tax where a membership or the residence is not stated.
import { describe, expect, it } from 'vitest'
import type { PersonProvision } from '../domains/provision'
import { estimateMarriedCouple, type MarriedEstimateInput, type SpouseIncome } from './married-estimate'

const noProvision: PersonProvision = { pensionOwnEur: 0, pensionEmployerEur: 0, healthBasicEur: 0, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: 0, reducedOtherCap: false }

function estimate(input: Partial<MarriedEstimateInput> & Pick<MarriedEstimateInput, 'a'>) {
  const result = estimateMarriedCouple({ year: 2025, b: null, children: 0, childBenefit: 0, rentalSurplus: 0, donations: 0, ...input })
  if (result.kind !== 'spanne') throw new Error(`expected a range, got ${result.kind}`)
  return result
}

describe('provision of a spouse working in Switzerland (range without the lines of the certificate)', () => {
  const crossBorder = (selfPaidHealthCare: number, otherProvisionEur: number): SpouseIncome => ({
    kind: 'crossBorder',
    wageEur: 90_000,
    swissWithholdingEur: 4_050,
    pensionContributionsEur: 8_000,
    otherProvisionEur,
    commuteAllowance: 0,
    selfPaidHealthCare,
  })

  // § 10 Abs. 4 EStG: other provision counts up to 2.800 € for someone who pays the health insurance alone; the
  // basic health insurance is deductible without a limit (Satz 4), so it is the floor of the upper end.
  it.each([
    ['health and other provision below the cap: both count', 500, 800, 8_500, 9_300],
    ['together above the cap: the cap of 2.800 €', 1_500, 2_000, 9_500, 10_800],
    ['health insurance alone above the cap: the health insurance', 3_000, 800, 11_000, 11_000],
  ] as const)('%s', (_name, health, other, from, to) => {
    expect(estimate({ a: crossBorder(health, other) }).provision).toEqual({ from, to })
  })

  it('a year with a German and a Swiss employer adds 91 to 93 % of the German contributions', () => {
    const mixed: SpouseIncome = {
      kind: 'mixed',
      grossWage: 30_000,
      wageTax: 3_000,
      socialSecurity: 6_000,
      soliWithheldEur: 0,
      wageEur: 50_000,
      swissWithholdingEur: 2_250,
      pensionContributionsEur: 4_000,
      otherProvisionEur: 700,
      commuteAllowance: 0,
      selfPaidHealthCare: 1_000,
    }
    const result = estimate({ a: mixed })
    // 6.000 · 91 % + 4.000 + 1.000 = 10.460; 6.000 · 93 % + 4.000 + (1.000 + 700) = 11.280.
    expect(result.provision).toEqual({ from: 10_460, to: 11_280 })
    // One Arbeitnehmer-Pauschbetrag for both wages, both taxes credited.
    expect(result.werbungskosten).toBe(1_230)
    expect(result.anrechnung).toBe(3_000 + 2_250)
    expect(result.breakdown?.totalIncomeEur).toBe(30_000 + 50_000 - 1_230)
  })
})

describe('zumutbare Belastung of a couple by the number of children (§ 33 Abs. 3 EStG)', () => {
  // Gesamtbetrag der Einkünfte 60.000 €, medical expenses 5.000 €, joint assessment. Zumutbare Belastung in steps
  // (BFH 19.1.2017, VI R 75/14) up to 15.340 €, up to 51.130 € and above:
  //   no child:       4 % · 15.340 + 5 % · 35.790 + 6 % · 8.870 = 613,60 + 1.789,50 + 532,20 = 2.935,30 € → 2.064,70 € deductible
  //   1 or 2 children: 2 % · 15.340 + 3 % · 35.790 + 4 % · 8.870 = 306,80 + 1.073,70 + 354,80 = 1.735,30 € → 3.264,70 €
  //   3 or more:       1 % · 15.340 + 1 % · 35.790 + 2 % · 8.870 = 153,40 +   357,90 + 177,40 =   688,70 € → 4.311,30 €
  // The children carry no allowance and no Kindergeld here, so nothing else about them changes the income.
  const withChildren = (children: number, healthExpensesEur = 5_000) =>
    estimate({
      a: { kind: 'selfEmployed', provision: noProvision },
      business: { a: { selfEmployedEur: 60_000 } },
      children,
      childAllowances: Array.from({ length: children }, () => ({ allowanceEur: 0, childBenefitEur: 0 })),
      healthExpensesCent: centsFromEuro(healthExpensesEur),
    }).taxableIncome.to

  const without = withChildren(0, 0)

  it('deducts what exceeds the zumutbare Belastung of each bracket', () => {
    expect(without - withChildren(0)).toBe(2_065)
    expect(without - withChildren(1)).toBe(3_265)
    expect(without - withChildren(2)).toBe(3_265)
    expect(without - withChildren(3)).toBe(4_311)
    expect(without - withChildren(4)).toBe(4_311)
  })

  it('takes a stated bracket over the number of children', () => {
    const stated = estimate({ a: { kind: 'selfEmployed', provision: noProvision }, business: { a: { selfEmployedEur: 60_000 } }, healthExpensesCent: centsFromEuro(5_000), childrenBracket: '3+' }).taxableIncome.to
    expect(without - stated).toBe(4_311)
  })

  it('deducts nothing without expenses', () => {
    expect(withChildren(3, 0)).toBe(without)
  })
})

describe('what the couple\'s estimate reports about a business', () => {
  const employee: SpouseIncome = { kind: 'employee', grossWage: 60_000, wageTax: 9_000, socialSecurity: 12_000, commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 0 }

  it('reports none for two employees without losses or prepayments', () => {
    expect(estimate({ a: employee }).business).toBeUndefined()
  })

  it.each([
    ['a business', { business: { a: { selfEmployedEur: 10_000 } } }],
    ['a loss carried forward', { losses: { carriedForwardEur: 5_000 } }],
    ['prepayments', { prepayments: { incomeTaxEur: 2_000 } }],
  ] as const)('reports it with %s', (_name, extra) => {
    expect(estimate({ a: employee, ...extra }).business).toBeDefined()
  })

  it('credits prepayments like tax withheld and takes a loss carried forward off the income', () => {
    const plain = estimate({ a: employee })
    const prepaid = estimate({ a: employee, prepayments: { incomeTaxEur: 2_000 } })
    const carried = estimate({ a: employee, losses: { carriedForwardEur: 5_000 } })

    expect(prepaid.incomeTax).toEqual(plain.incomeTax)
    expect(prepaid.result).toEqual({ from: plain.result.from + 2_000, to: plain.result.to + 2_000 })
    expect(carried.taxableIncome).toEqual({ from: plain.taxableIncome.from - 5_000, to: plain.taxableIncome.to - 5_000 })
    expect(carried.business?.losses.gdeAfterLossesEur).toBe(plain.breakdown!.totalIncomeEur - 5_000)
  })
})

describe('church tax of a couple where something is not stated', () => {
  const selfEmployed: SpouseIncome = { kind: 'selfEmployed', provision: noProvision }
  const base = { a: selfEmployed, b: selfEmployed, business: { a: { selfEmployedEur: 60_072 } } }
  const church = (a: 'member' | 'none' | 'unknown', b: 'member' | 'none' | 'unknown', state: 'BY' | null = 'BY') => ({
    churchTax: {
      state,
      postalCode: null,
      a: { membership: a === 'member' ? ({ kind: 'member', church: 'RK' } as const) : ({ kind: a } as const), withheld: null },
      b: { membership: b === 'member' ? ({ kind: 'member', church: 'RK' } as const) : ({ kind: b } as const), withheld: null },
    },
  })

  it('capital income bears the plain 25 % while a membership is unknown, and the reduced rate once both are stated', () => {
    const plain = estimate({ ...base, ...church('none', 'none') })
    const unknown = estimate({ ...base, ...church('member', 'unknown'), capitalIncomeEur: 4_000 })
    const members = estimate({ ...base, ...church('member', 'member'), capitalIncomeEur: 4_000 })
    const noFacts = estimate({ ...base, capitalIncomeEur: 4_000 })

    expect(unknown.incomeTax.to).toBe(plain.incomeTax.to + 1_000)
    expect(noFacts.incomeTax.to).toBe(plain.incomeTax.to + 1_000)
    // Bayern, 8 %: 4.000 / 4,08 = 980 € (§ 32d Abs. 1 Satz 3–5 EStG).
    expect(members.incomeTax.to).toBe(plain.incomeTax.to + 980)
  })

  it('brackets the church tax between 8 % and 9 % for two members whose state of residence is unknown', () => {
    const result = estimate({ ...base, ...church('member', 'member', null) })
    // Joint tax 8.606 €: 8 % = 688,48 €, 9 % = 774,54 €.
    expect(result.churchTax).toMatchObject({ kind: 'spanne', due: { from: 688, to: 774 } })
  })

  it('a couple without any income owes no church tax, and the amounts stay numbers', () => {
    const result = estimate({ a: selfEmployed, b: selfEmployed, ...church('member', 'none') })
    expect(result.incomeTax).toEqual({ from: 0, to: 0 })
    expect(result.churchTax).toMatchObject({ kind: 'spanne', due: { from: 0, to: 0 } })
  })
})
