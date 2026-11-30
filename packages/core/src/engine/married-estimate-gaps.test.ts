// Three rules of the couple's estimate, each with a hand-derived case: the Kinderfreibetrag comparison child
// by child, the flat tax on capital income of a church member, and the Günstigerprüfung beside a § 35 credit.
import { describe, expect, it } from 'vitest'
import { mostFavourableCheckOnEstimate } from '../domains/most-favourable-check'
import type { PersonProvision } from '../domains/provision'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'

const noProvision: PersonProvision = { pensionOwnEur: 0, pensionEmployerEur: 0, healthBasicEur: 0, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: 0, reducedOtherCap: false }

/** A couple living on one freelance profit; the zvE is the profit less the Sonderausgaben-Pauschbetrag of 72 €. */
function couple(year: number, zvE: number, extra: Partial<MarriedEstimateInput> = {}): MarriedEstimateInput {
  return { year, a: { kind: 'selfEmployed', provision: noProvision }, b: null, children: 0, childBenefit: 0, rentalSurplus: 0, donations: 0, business: { a: { selfEmployedEur: zvE + 72 } }, ...extra }
}

function exact(input: MarriedEstimateInput) {
  const estimate = estimateMarriedCouple(input)
  if (estimate.kind !== 'spanne') throw new Error('expected an estimate')
  return estimate
}

describe('Kinderfreibetrag against Kindergeld, child by child (§ 31 Satz 4 EStG, oldest first)', () => {
  // 2024: 9.540 € of allowances and 3.000 € of Kindergeld a child. Splitting tariff 2024 on 84.000 € = 16.228 €,
  // on 74.460 € = 13.160 €, on 64.920 € = 10.256 €; on 88.000 € = 17.564 €, on 78.460 € = 14.426 €, on 68.920 € = 11.454 €.
  const twoChildren = { children: 2, childAllowanceEur: 19_080, childBenefit: 6_000, childAllowances: [{ allowanceEur: 9_540, childBenefitEur: 3_000 }, { allowanceEur: 9_540, childBenefitEur: 3_000 }] }

  it('deducts the allowance for the first child only when the second saves less than its Kindergeld', () => {
    // First child: 16.228 − 13.160 = 3.068 € > 3.000 € → allowance. Second: 13.160 − 10.256 = 2.904 € < 3.000 € → Kindergeld.
    // Tax 13.160 + 3.000 = 16.160 €; together the two would save 5.972 € < 6.000 € and none would be deducted (16.228 €).
    const estimate = exact(couple(2024, 84_000, twoChildren))
    expect(estimate.childAllowanceUsed).toBe(true)
    expect(estimate.taxableIncome).toEqual({ from: 74_460, to: 74_460 })
    expect(estimate.incomeTax).toEqual({ from: 16_160, to: 16_160 })
    expect(estimate.breakdown?.childAllowance).toEqual({ allowanceEur: 9_540, childBenefitEur: 3_000, used: true })
  })

  it('does not deduct the second allowance because the two together would win', () => {
    // First: 17.564 − 14.426 = 3.138 € > 3.000 €. Second: 14.426 − 11.454 = 2.972 € < 3.000 €.
    // Tax 14.426 + 3.000 = 17.426 € (both deducted: 11.454 + 6.000 = 17.454 €).
    const estimate = exact(couple(2024, 88_000, twoChildren))
    expect(estimate.taxableIncome).toEqual({ from: 78_460, to: 78_460 })
    expect(estimate.incomeTax).toEqual({ from: 17_426, to: 17_426 })
  })

  it('measures Soli and church tax on the tax after all allowances all the same (§ 51a Abs. 2 EStG)', () => {
    const church = { state: 'BY' as const, postalCode: '93047', a: { membership: { kind: 'member' as const, church: 'RK' as const }, withheld: null }, b: { membership: { kind: 'member' as const, church: 'RK' as const }, withheld: null } }
    // 8 % of the tariff tax on 84.000 − 19.080 = 64.920 €: 8 % × 10.256 = 820,48 → 820 €.
    expect(exact(couple(2024, 84_000, { ...twoChildren, churchTax: church })).churchTax).toMatchObject({ due: { from: 820, to: 820 } })
  })

  it('keeps one comparison over the sums when the children are not given one by one', () => {
    const estimate = exact(couple(2024, 84_000, { children: 2, childAllowanceEur: 19_080, childBenefit: 6_000 }))
    expect(estimate.childAllowanceUsed).toBe(false)
    expect(estimate.incomeTax).toEqual({ from: 16_228, to: 16_228 })
  })
})

describe('flat tax on capital income of a church member (§ 32d Abs. 1 Satz 3–5 EStG)', () => {
  const member = { membership: { kind: 'member' as const, church: 'RK' as const }, withheld: null }
  const none = { membership: { kind: 'none' as const }, withheld: null }
  // zvE 120.000 € in 2025: splitting tariff 2 × 14.415 = 28.830 €; 8 % of it = 2.306 €.
  const base = (church: MarriedEstimateInput['churchTax'], extra: Partial<MarriedEstimateInput> = {}) => exact(couple(2025, 120_000, { capitalIncomeEur: 7_600, churchTax: church, ...extra }))

  it('lowers the rate by the church tax and charges that church tax when both are members', () => {
    // 7.600 / 4,08 = 1.862,74 → 1.862 € instead of 1.900 €; church tax 8 % × 1.862 = 148,96 → 148 €; Soli 5,5 % × 1.862 = 102,41 €.
    const estimate = base({ state: 'BY', postalCode: '93047', a: member, b: member })
    expect(estimate.incomeTax).toEqual({ from: 28_830 + 1_862, to: 28_830 + 1_862 })
    expect(estimate.breakdown?.capitalFlatTaxEur).toBe(1_862)
    expect(estimate.solidaritaetszuschlag).toEqual({ from: 102.41, to: 102.41 })
    expect(estimate.churchTax).toMatchObject({ kind: 'spanne', due: { from: 2_306 + 148, to: 2_306 + 148 }, withheld: 0 })
  })

  it('credits the church tax a bank withheld on it', () => {
    const estimate = base({ state: 'BY', postalCode: '93047', a: member, b: member }, { capitalTaxWithheldEur: 1_964.41, capitalChurchTaxWithheldEur: 148 })
    expect(estimate.churchTax).toMatchObject({ due: { from: 2_454, to: 2_454 }, withheld: 148 })
  })

  it('charges it on the member’s part only: nothing for a depot of the spouse without a church', () => {
    const ofB = base({ state: 'BY', postalCode: '93047', a: member, b: none }, { capitalIncomeOfBEur: 7_600 })
    expect(ofB.breakdown?.capitalFlatTaxEur).toBe(1_900)
    expect(ofB.solidaritaetszuschlag).toEqual({ from: 104.5, to: 104.5 })
    // A joint depot: 3.800 € each. A: 3.800 / 4,08 = 931 €, church tax 74 €; B: 25 % × 3.800 = 950 €.
    const joint = base({ state: 'BY', postalCode: '93047', a: member, b: none }, { capitalIncomeOfBEur: 3_800 })
    expect(joint.breakdown?.capitalFlatTaxEur).toBe(931 + 950)
    // A alone earns the profit, so the whole tariff tax is A's share: 2.306 € + 74 €.
    expect(joint.churchTax).toMatchObject({ due: { from: 2_306 + 74, to: 2_306 + 74 } })
  })

  it('stays at 25 % without a church', () => {
    const estimate = base({ state: 'BY', postalCode: '93047', a: none, b: none })
    expect(estimate.incomeTax).toEqual({ from: 28_830 + 1_900, to: 28_830 + 1_900 })
    expect(estimate.churchTax).toEqual({ kind: 'none' })
  })
})

describe('Günstigerprüfung beside a § 35 credit (§ 32d Abs. 6 EStG)', () => {
  // The household of self-employed-household.test.ts, 2025: zvE 166.841,11 €, tariff tax 48.248 €, credit volume 17.864 €,
  // trade income 152.149,11 € of 227.037,11 € positive income; capital income 9.600 − 2.000 = 7.600 €.
  const input = { kapitalertraege: 9_600, year: 2025, assessmentType: 'zusammen' as const, taxableIncome: { from: 166_841.11, to: 166_841.11 }, progressionIncomeEur: 0 }
  const credit = { volumeEur: 17_864, tradeIncomeEur: 152_149.11, totalIncomeEur: 227_037.11 }

  it('measures the Soli of the personal rate on the tax after the credit', () => {
    // With the capital income the tariff tax is 51.440 €; the ceiling 152.149,11 / 234.637,11 × 51.440 = 33.355,97 € still
    // leaves the full 17.864 €. Tax after credit 33.576 € against 30.384 €: both below the Freigrenze of 39.900 €, no Soli.
    // Personal rate: 3.192 € against the flat 2.004,50 €.
    expect(mostFavourableCheckOnEstimate({ ...input, tradeTaxCredit: credit })).toMatchObject({ recommendation: 'abgeltung', flatRateTax: 2_004.5, personal: 3_192, delta: 1_187.5 })
  })

  it('counts a credit the capital income cuts: it widens the denominator of the ceiling', () => {
    // Trade 30.000 € of 60.000 € positive income, zvE 60.000 € (2025), volume 6.000 €. Tariff tax 2 × 4.303 = 8.606 €,
    // ceiling 30.000 / 60.000 × 8.606 = 4.303 € → 4.303 € of tax. With 7.600 €: zvE 67.600 → 2 × 5.408 = 10.816 €; ceiling
    // 30.000 / 67.600 × 10.816 = 4.800 € → 6.016 €. Personal rate 6.016 − 4.303 = 1.713 € (without the credit 2.210 €), below the flat 2.004,50 €.
    const check = mostFavourableCheckOnEstimate({ ...input, taxableIncome: { from: 60_000, to: 60_000 }, tradeTaxCredit: { volumeEur: 6_000, tradeIncomeEur: 30_000, totalIncomeEur: 60_000 } })
    expect(check).toMatchObject({ recommendation: 'persoenlich', personal: 1_713 })
  })

  it('is as before without a trade', () => {
    expect(mostFavourableCheckOnEstimate(input)).toMatchObject({ personal: 3_571.85 })
  })

  it('gets the facts of the credit from the estimate', () => {
    const estimate = exact(couple(2025, 60_000, { business: { a: { selfEmployedEur: 30_072, tradeEur: 30_000, tradeTax: [{ baseAmountEur: 1_500, tradeTaxEur: 6_300 }] } } }))
    expect(estimate.business?.tradeTaxCreditBasis).toEqual({ volumeEur: 6_000, tradeIncomeEur: 30_000, totalIncomeEur: 60_072 })
  })
})
