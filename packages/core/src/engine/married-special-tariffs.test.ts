// The special tariffs of a couple (§ 34 Abs. 1 and 3, § 34a EStG) in the joint assessment.
//
// Spouses assessed together are taxed on their joint income (§ 26b EStG): which of them realised a § 16 gain
// or retained a profit does not change the tax. So a couple in which each spouse has such an item must owe
// what a couple owes in which one spouse has both — with the same incomes. Until 2026-12-02 no test ran the
// merging of the two spouses' items at all (61 mutants without coverage in the mutation report).
import { describe, expect, it } from 'vitest'
import { withSpecialTariffs, type SpecialTariffFacts } from '../domains/business/special-tariffs'
import type { PersonProvision } from '../domains/provision'
import { incomeTax } from '../math/tarif'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'

const PROVISION: PersonProvision = {
  pensionOwnEur: 6_000,
  pensionEmployerEur: 0,
  healthBasicEur: 5_000,
  healthWithSickPayEur: 0,
  careEur: 800,
  employerSubsidyEur: 0,
  otherEur: 0,
  reducedOtherCap: false,
}

/** Both spouses live on a trade of 90.000 € and 60.000 €; `a` and `b` are the special items inside those profits. */
function couple(a: SpecialTariffFacts | undefined, b: SpecialTariffFacts | undefined, year = 2025) {
  const input: MarriedEstimateInput = {
    year,
    a: { kind: 'selfEmployed', provision: PROVISION },
    b: { kind: 'selfEmployed', provision: PROVISION },
    children: 0,
    childBenefit: 0,
    rentalSurplus: 0,
    donations: 0,
    business: {
      a: { tradeEur: 90_000, ...(a ? { special: a } : {}) },
      b: { tradeEur: 60_000, ...(b ? { special: b } : {}) },
    },
  }
  const estimate = estimateMarriedCouple(input)
  if (estimate.kind !== 'spanne') throw new Error(`expected a range, got ${estimate.kind}`)
  return estimate
}

const amounts = (estimate: ReturnType<typeof couple>) => ({
  taxableIncome: estimate.taxableIncome,
  incomeTax: estimate.incomeTax,
  soli: estimate.solidaritaetszuschlag,
  result: estimate.result,
})

describe('special tariffs of a couple: whose item it is does not change the tax (§ 26b EStG)', () => {
  const plain = couple(undefined, undefined)

  it('two gains under the Fünftelregelung count as one gain of their sum', () => {
    const each = couple({ extraordinary: { gainEur: 40_000, method: 'fuenftel' } }, { extraordinary: { gainEur: 25_000, method: 'fuenftel' } })
    const one = couple({ extraordinary: { gainEur: 65_000, method: 'fuenftel' } }, undefined)

    expect(amounts(each)).toEqual(amounts(one))
    // The Fünftelregelung lowers the tax of this couple, and never the income.
    expect(each.taxableIncome).toEqual(plain.taxableIncome)
    expect(each.incomeTax.to).toBeLessThan(plain.incomeTax.to)
  })

  it('a gain of the second spouse alone counts like the same gain of the first', () => {
    const ofB = couple(undefined, { extraordinary: { gainEur: 30_000, method: 'fuenftel' } })
    const ofA = couple({ extraordinary: { gainEur: 30_000, method: 'fuenftel' } }, undefined)

    expect(amounts(ofB)).toEqual(amounts(ofA))
    expect(ofB.incomeTax.to).toBeLessThan(plain.incomeTax.to)
  })

  it('one reduced rate and one Fünftelregelung: the second gain rides along as the fifth-rule part', () => {
    const each = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt' } }, { extraordinary: { gainEur: 20_000, method: 'fuenftel' } })
    const one = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt', fifthGainEur: 20_000 } }, undefined)

    expect(amounts(each)).toEqual(amounts(one))
  })

  it('the order of the spouses does not matter for a reduced rate beside a Fünftelregelung', () => {
    const reducedIsB = couple({ extraordinary: { gainEur: 20_000, method: 'fuenftel' } }, { extraordinary: { gainEur: 50_000, method: 'ermaessigt' } })
    const one = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt', fifthGainEur: 20_000 } }, undefined)

    expect(amounts(reducedIsB)).toEqual(amounts(one))
  })

  // The estimate models one reduced rate per year (see mergedSpecial). Whether each spouse may claim § 34 Abs. 3
  // for their own gain in a joint assessment is not verified here; this pins what the model does today.
  it('two gains asking for the reduced rate: the larger one gets it, the other the Fünftelregelung', () => {
    const largerIsB = couple({ extraordinary: { gainEur: 20_000, method: 'ermaessigt' } }, { extraordinary: { gainEur: 50_000, method: 'ermaessigt' } })
    const largerIsA = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt' } }, { extraordinary: { gainEur: 20_000, method: 'ermaessigt' } })
    const one = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt', fifthGainEur: 20_000 } }, undefined)
    const smallerReduced = couple({ extraordinary: { gainEur: 20_000, method: 'ermaessigt', fifthGainEur: 50_000 } }, undefined)

    expect(amounts(largerIsB)).toEqual(amounts(one))
    expect(amounts(largerIsA)).toEqual(amounts(one))
    // Giving the reduced rate to the smaller gain is a different, higher tax: the choice is not arbitrary.
    expect(smallerReduced.incomeTax.to).toBeGreaterThan(one.incomeTax.to)
  })

  it('a fifth-rule part a spouse already carries is kept when the gains are merged', () => {
    const each = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt', fifthGainEur: 5_000 } }, { extraordinary: { gainEur: 15_000, method: 'fuenftel' } })
    const one = couple({ extraordinary: { gainEur: 50_000, method: 'ermaessigt', fifthGainEur: 20_000 } }, undefined)

    expect(amounts(each)).toEqual(amounts(one))
  })

  it('retained profits of both spouses add up: favoured amount, its tax and the recapture (§ 34a EStG)', () => {
    const each = couple({ retained: { favouredEur: 20_000, taxEur: 5_650, recaptureEur: 300 } }, { retained: { favouredEur: 10_000, taxEur: 2_825, recaptureEur: 200 } })
    const one = couple({ retained: { favouredEur: 30_000, taxEur: 8_475, recaptureEur: 500 } }, undefined)

    expect(amounts(each)).toEqual(amounts(one))
    expect(each.incomeTax.to).not.toBe(plain.incomeTax.to)
  })

  it('each part of a retained profit counts on its own', () => {
    const base = couple({ retained: { favouredEur: 20_000, taxEur: 5_650, recaptureEur: 0 } }, { retained: { favouredEur: 10_000, taxEur: 2_825, recaptureEur: 0 } })
    const moreTax = couple({ retained: { favouredEur: 20_000, taxEur: 5_650, recaptureEur: 0 } }, { retained: { favouredEur: 10_000, taxEur: 3_825, recaptureEur: 0 } })
    const recapture = couple({ retained: { favouredEur: 20_000, taxEur: 5_650, recaptureEur: 0 } }, { retained: { favouredEur: 10_000, taxEur: 2_825, recaptureEur: 1_000 } })
    const lessFavoured = couple({ retained: { favouredEur: 20_000, taxEur: 5_650, recaptureEur: 0 } }, { retained: { favouredEur: 0, taxEur: 2_825, recaptureEur: 0 } })

    expect(moreTax.incomeTax.to).toBe(base.incomeTax.to + 1_000)
    expect(recapture.incomeTax.to).toBe(base.incomeTax.to + 1_000)
    // 10.000 € more at the tariff instead of at the special rate.
    expect(lessFavoured.incomeTax.to).toBeGreaterThan(base.incomeTax.to)
  })

  it('a gain of one spouse and a retained profit of the other are both applied', () => {
    const each = couple({ extraordinary: { gainEur: 40_000, method: 'fuenftel' } }, { retained: { favouredEur: 10_000, taxEur: 2_825, recaptureEur: 0 } })
    const one = couple({ extraordinary: { gainEur: 40_000, method: 'fuenftel' }, retained: { favouredEur: 10_000, taxEur: 2_825, recaptureEur: 0 } }, undefined)
    const gainOnly = couple({ extraordinary: { gainEur: 40_000, method: 'fuenftel' } }, undefined)

    expect(amounts(each)).toEqual(amounts(one))
    expect(each.incomeTax.to).not.toBe(gainOnly.incomeTax.to)
  })
})

// The comparisons above hold both couples against each other; these hold the couple against the tariff
// function of § 34 and § 34a itself (special-tariffs.ts, tested against the examples of H 34.2 EStH), applied
// to the splitting tariff on the couple's taxable income.
describe('special tariffs of a couple: the tax is § 34 / § 34a on the splitting tariff', () => {
  const splitting = (z: number) => 2 * incomeTax(Math.floor(z / 2), 2025)
  const expected = (facts: SpecialTariffFacts, taxableIncome: number) => withSpecialTariffs(splitting, facts)(taxableIncome)

  it.each([
    ['a Fünftelregelung gain of the first spouse', { extraordinary: { gainEur: 40_000, method: 'fuenftel' } }, undefined, { extraordinary: { gainEur: 40_000, method: 'fuenftel' } }],
    ['a Fünftelregelung gain of each spouse', { extraordinary: { gainEur: 40_000, method: 'fuenftel' } }, { extraordinary: { gainEur: 25_000, method: 'fuenftel' } }, { extraordinary: { gainEur: 65_000, method: 'fuenftel' } }],
    ['a reduced-rate gain alone', undefined, { extraordinary: { gainEur: 50_000, method: 'ermaessigt' } }, { extraordinary: { gainEur: 50_000, method: 'ermaessigt' } }],
    ['a reduced-rate gain beside a Fünftelregelung gain', { extraordinary: { gainEur: 20_000, method: 'fuenftel' } }, { extraordinary: { gainEur: 50_000, method: 'ermaessigt' } }, { extraordinary: { gainEur: 50_000, method: 'ermaessigt', fifthGainEur: 20_000 } }],
    ['retained profits of both', { retained: { favouredEur: 20_000, taxEur: 5_650, recaptureEur: 300 } }, { retained: { favouredEur: 10_000, taxEur: 2_825, recaptureEur: 200 } }, { retained: { favouredEur: 30_000, taxEur: 8_475, recaptureEur: 500 } }],
  ] as const)('%s', (_name, a, b, merged) => {
    const estimate = couple(a, b)
    expect(estimate.incomeTax.to).toBe(expected(merged, estimate.taxableIncome.to))
    expect(estimate.incomeTax.from).toBe(expected(merged, estimate.taxableIncome.from))
    // The special tariff is not the plain splitting tariff on the same income.
    expect(estimate.incomeTax.to).not.toBe(splitting(estimate.taxableIncome.to))
  })

  it('without a special item the tax is the plain splitting tariff', () => {
    const estimate = couple(undefined, undefined)
    expect(estimate.incomeTax.to).toBe(splitting(estimate.taxableIncome.to))
  })
})
