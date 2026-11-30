// A whole self-employed household through the estimate (ADR-0101, ADR-0054): joint assessment, children,
// a trade with Gewerbesteuer and § 35, a freelance profession beside a wage, two rented flats and capital
// income above the Sparer-Pauschbetrag. Every person and figure is invented.
//
// The household: A runs a garden-supply wholesale (Gewerbebetrieb, Hebesatz 425 %) and is Roman Catholic;
// B is an architect (freelance) with a small teaching wage and belongs to no church. They live in Bavaria
// (8 %, no Kappung, no besonderes Kirchgeld). Children: born 2012, 2016 and in May 2025. A owns two rented
// flats. B holds a depot at a foreign broker, so nothing is withheld on its income.
//
// The expected values are worked out by hand from the law and the parameters of the year; the comment
// above each one is its derivation. The trade profit of 2025 is the profit of the book that
// `apps/api/test/business-full-year.test.ts` keeps through the real service.
import { describe, expect, it } from 'vitest'
import { tradeTaxReturn } from '../domains/business/trade-tax'
import { mostFavourableCheckOnEstimate } from '../domains/most-favourable-check'
import type { PersonProvision } from '../domains/provision'
import { rentalPropertyFacts, type RentalObjectData } from '../domains/rental'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'

const HEBESATZ_PERCENT = 425

/** A: Basisrente 12.000 €, voluntary statutory health insurance without Krankengeld 9.840 €, care 2.160 €, liability insurance 600 €. */
const provisionA: PersonProvision = {
  pensionOwnEur: 12_000,
  pensionEmployerEur: 0,
  healthBasicEur: 9_840,
  healthWithSickPayEur: 0,
  careEur: 2_160,
  employerSubsidyEur: 0,
  otherEur: 600,
  reducedOtherCap: false,
}

/** B's wage of 18.000 €: RV 9,3 % each side, KV 8,55 % with Krankengeld, PV 1,8 %, AV 1,3 %. */
const provisionB: PersonProvision = {
  pensionOwnEur: 1_674,
  pensionEmployerEur: 1_674,
  healthBasicEur: 1_539,
  healthWithSickPayEur: 1_539,
  careEur: 324,
  employerSubsidyEur: 0,
  otherEur: 234,
  reducedOtherCap: true,
}

const recorded = (value: number) => ({ kind: 'erfasst', value }) as const

/** Flat 1: built 1998, building cost 240.000 €. Flat 2: built 1921, building cost 180.000 €. */
const flat1: RentalObjectData = { id: 'flat-1', mieteinnahmen: recorded(13_200), anschaffungskosten: recorded(240_000), baujahr: recorded(1998), werbungskosten: recorded(3_150) }
const flat2: RentalObjectData = { id: 'flat-2', mieteinnahmen: recorded(8_400), anschaffungskosten: recorded(180_000), baujahr: recorded(1921), werbungskosten: recorded(9_650) }

/**
 * Anlage V of one flat: rent and Umlagen less running costs, loan interest and the linear AfA of the core
 * (the sum the API's estimate service forms from the same fields).
 */
function rentalResult(flat: RentalObjectData, facts: { umlagenEur: number; costsEur: number; interestEur: number }): number {
  const rent = flat.mieteinnahmen.kind === 'erfasst' ? flat.mieteinnahmen.value : 0
  return rent + facts.umlagenEur - facts.costsEur - facts.interestEur - (rentalPropertyFacts(flat).depreciation?.amount ?? 0)
}

const church = {
  state: 'BY' as const,
  postalCode: '93047',
  a: { membership: { kind: 'member' as const, church: 'RK' as const }, withheld: null },
  b: { membership: { kind: 'none' as const }, withheld: null },
}

function exact(estimate: ReturnType<typeof estimateMarriedCouple>) {
  if (estimate.kind !== 'spanne') throw new Error('expected an estimate')
  return estimate
}

describe('linear AfA of the two flats (§ 7 Abs. 4 Satz 1 Nr. 2 EStG)', () => {
  it('takes 2 % for the flat of 1998 and 2,5 % for the one of 1921', () => {
    // Completed after 31.12.1924 and before 1.1.2023: 2 % of 240.000 € = 4.800 €.
    expect(rentalPropertyFacts(flat1).depreciation?.amount).toBe(4_800)
    // Completed before 1.1.1925: 2,5 % of 180.000 € = 4.500 €.
    expect(rentalPropertyFacts(flat2).depreciation?.amount).toBe(4_500)
  })
})

describe('2025: the trade above the Gewerbesteuer allowance, the child allowances win', () => {
  /** Profit of the wholesale by Betriebsvermögensvergleich, the Gewerbesteuer added back (§ 4 Abs. 5b EStG). */
  const tradeProfitEur = 152_149.11
  // Flat 1: 13.200 + 2.400 − 3.150 − 4.100 − 4.800 = 3.550 €. Flat 2 (new roof): 8.400 + 1.800 − 9.650 − 3.900 − 4.500 = −7.850 €.
  const rentalEur = rentalResult(flat1, { umlagenEur: 2_400, costsEur: 3_150, interestEur: 4_100 }) + rentalResult(flat2, { umlagenEur: 1_800, costsEur: 9_650, interestEur: 3_900 })
  // § 11 GewStG: 152.149,11 → 152.100 − 24.500 = 127.600 € × 3,5 % = 4.466 €; § 16: × 425 % = 18.980,50 €.
  const gewst = tradeTaxReturn({ year: 2025, profitEur: tradeProfitEur, multiplierPercent: HEBESATZ_PERCENT })

  const input: MarriedEstimateInput = {
    year: 2025,
    a: { kind: 'selfEmployed', provision: provisionA },
    // Entfernungspauschale 1.512 € above the Arbeitnehmer-Pauschbetrag of 1.230 €.
    b: { kind: 'employee', grossWage: 18_000, wageTax: 1_104, soliWithheldEur: 0, socialSecurity: 3_771, commuteAllowance: 1_512, selfPaidHealthCare: 0, provision: provisionB },
    business: {
      a: { tradeEur: tradeProfitEur, tradeTax: [{ baseAmountEur: gewst.baseAmountEur, tradeTaxEur: gewst.tradeTaxEur }] },
      b: { selfEmployedEur: 58_400 },
    },
    children: 3,
    // § 32 Abs. 6 EStG 2025: 9.600 € a child; the child born in May counts 8 months: 9.600 × 8/12 = 6.400 €.
    childAllowanceEur: 9_600 + 9_600 + 6_400,
    // § 66 EStG 2025: 255 € a month: 2 × 3.060 € + 8 × 255 € = 8.160 €.
    childBenefit: 3_060 + 3_060 + 2_040,
    childAllowances: [{ allowanceEur: 9_600, childBenefitEur: 3_060 }, { allowanceEur: 9_600, childBenefitEur: 3_060 }, { allowanceEur: 6_400, childBenefitEur: 2_040 }],
    childrenProvision: { healthBasicEur: 1_440, careEur: 180, otherEur: 0 },
    rentalSurplus: rentalEur,
    donations: 1_200,
    // B's foreign depot: 9.600 € less the joint Sparer-Pauschbetrag of 2.000 € (§ 20 Abs. 9 EStG).
    capitalIncomeEur: 9_600 - 2_000,
    // The depot is B's alone: no church tax on it, the rate stays at 25 % (§ 32d Abs. 1 Satz 1 EStG).
    capitalIncomeOfBEur: 9_600 - 2_000,
    capitalTaxWithheldEur: 0,
    churchTax: church,
    prepayments: { incomeTaxEur: 40_000, soliEur: 1_200 },
  }

  it('computes Messbetrag and Gewerbesteuer of the wholesale', () => {
    expect(gewst).toMatchObject({ roundedTradeIncomeEur: 152_100, allowanceEur: 24_500, baseAmountEur: 4_466, tradeTaxEur: 18_980.5 })
  })

  it('nets the two flats to a loss of 4.300 €', () => {
    expect(rentalEur).toBe(-4_300)
  })

  it('pins the assessment of the household', () => {
    const estimate = exact(estimateMarriedCouple(input))

    // Summe der Einkünfte: trade 152.149,11 + freelance 58.400 + wage 18.000 − 1.512 = 16.488 + rental −4.300 = 222.737,11 €.
    expect(estimate.werbungskosten).toBe(1_512)
    expect(estimate.breakdown?.totalIncomeEur).toBeCloseTo(222_737.11, 2)
    expect(estimate.breakdown?.rentalSurplusEur).toBe(-4_300)
    expect(estimate.business).toMatchObject({ selfEmployedEur: 58_400, tradeEur: 152_149.11 })
    expect(estimate.business?.gdeEur).toBeCloseTo(222_737.11, 2)

    // § 10 Abs. 3 EStG: pension 12.000 + 1.674 + 1.674 = 15.348 € (below 2 × 29.344 €), 100 %, less the employer's 1.674 € = 13.674 €.
    // § 10 Abs. 1 Nr. 3: health 9.840 + 1.539 + 1.440 (children) = 12.819 €, less 4 % of 1.539 € = 61 € for the Krankengeld claim,
    // care 2.160 + 324 + 180 = 2.664 € → 15.422 €. Other provision 834 € finds no room: the caps 2.800 + 1.900 = 4.700 € are used up (§ 10 Abs. 4 Satz 4).
    expect(estimate.breakdown?.provision).toMatchObject({ pensionEur: 13_674, sickPayCutEur: 61, basicEur: 15_422, otherCapEur: 4_700, healthCareOtherEur: 15_422, totalEur: 29_096 })
    expect(estimate.provision).toEqual({ from: 29_096, to: 29_096 })
    // Donations 1.200 € above the Sonderausgaben-Pauschbetrag of 72 € (§ 10c EStG).
    expect(estimate.specialExpenses).toBe(1_200)

    // Einkommen 222.737,11 − 29.096 − 1.200 = 192.441,11 €. § 31 EStG: splitting tariff 2025 on 192.441 € is
    // 2 × (0,42 × 96.220 − 10.911,92 = 29.500) = 59.000 €; with the allowances of 25.600 € on 166.841 € it is
    // 2 × (0,42 × 83.420 − 10.911,92 = 24.124) = 48.248 €. The saving of 10.752 € is above the Kindergeld of 8.160 €
    // and so it is for each child on its own, oldest first (0,42 × 9.600 = 4.032 € > 3.060 € twice, 0,42 × 6.400 = 2.688 € > 2.040 €):
    // all three allowances are deducted.
    expect(estimate.childAllowanceUsed).toBe(true)
    expect(estimate.breakdown?.childAllowance).toEqual({ allowanceEur: 25_600, childBenefitEur: 8_160, used: true })
    // zvE (§ 2 Abs. 5 EStG): 192.441,11 − 25.600 = 166.841,11 €.
    expect(estimate.taxableIncome.from).toBeCloseTo(166_841.11, 2)
    expect(estimate.taxableIncome.to).toBeCloseTo(166_841.11, 2)
    expect(estimate.breakdown?.tariffTax).toEqual({ from: 48_248, to: 48_248 })

    // § 35 EStG: 4,0 × 4.466 = 17.864 € (below the Gewerbesteuer of 18.980,50 €). Ermäßigungshöchstbetrag:
    // 152.149,11 / (152.149,11 + 58.400 + 16.488; the rental loss counts 0) × 48.248 = 32.333,43 € — the full 17.864 € are credited.
    expect(estimate.business?.tradeTaxCredit).toEqual({ from: 17_864, to: 17_864 })
    // § 32d Abs. 1 EStG: 25 % of 7.600 € = 1.900 €.
    expect(estimate.breakdown?.capitalFlatTaxEur).toBe(1_900)
    // Festzusetzende Einkommensteuer: 48.248 − 17.864 = 30.384 €, + Kindergeld 8.160 € (§ 31 Satz 4) + 1.900 € = 40.444 €.
    expect(estimate.incomeTax).toEqual({ from: 40_444, to: 40_444 })

    // § 3 SolZG: the basis is the tax after the allowances and after § 35: 30.384 €, below the joint Freigrenze of
    // 39.900 € → nothing on the tariff tax (without § 35 it would be 11,9 % × 8.348 € = 993,41 €). The flat tax
    // bears 5,5 % from the first euro: 104,50 €.
    expect(estimate.solidaritaetszuschlag).toEqual({ from: 104.5, to: 104.5 })

    // Kirchensteuer of A in the glaubensverschiedene Ehe (Art. 9 Abs. 1 Nr. 2 BayKirchStG): the joint tax after
    // the child allowances and before § 35 (§ 51a Abs. 2 Satz 3 EStG), 48.248 €, is split by the tax each spouse's
    // own Einkünfte bear under the Grundtarif. A: 152.149,11 − 4.300 = 147.849 € → 0,42 × 147.849 − 10.911,92 = 51.184 €.
    // B: 58.400 + 16.488 = 74.888 € → 20.541 €. A's share 51.184 / 71.725; 8 % of 48.248 × 0,713614 = 2.754,43 → 2.754 €.
    expect(estimate.churchTax).toEqual({ kind: 'spanne', due: { from: 2_754, to: 2_754 }, withheld: 0, capOnApplication: false })

    // Credited: wage tax 1.104 € + Vorauszahlungen 40.000 € = 41.104 €; Soli prepaid 1.200 €.
    expect(estimate.anrechnung).toBe(41_104)
    // 41.104 + 1.200 − 40.444 − 104,50 − 2.754 = −998,50 €: a payment of 998,50 €.
    expect(estimate.result).toEqual({ from: -998.5, to: -998.5 })
  })

  it('keeps the flat rate on the capital income in the Günstigerprüfung (§ 32d Abs. 6 EStG)', () => {
    const estimate = exact(estimateMarriedCouple(input))
    // The § 35 facts of the estimate: volume 17.864 €, trade income 152.149,11 € of 227.037,11 € positive income.
    expect(estimate.business?.tradeTaxCreditBasis?.volumeEur).toBe(17_864)
    expect(estimate.business?.tradeTaxCreditBasis?.tradeIncomeEur).toBeCloseTo(152_149.11, 2)
    expect(estimate.business?.tradeTaxCreditBasis?.totalIncomeEur).toBeCloseTo(227_037.11, 2)
    const check = mostFavourableCheckOnEstimate({ kapitalertraege: 9_600, year: 2025, assessmentType: 'zusammen', taxableIncome: estimate.taxableIncome, progressionIncomeEur: 0, tradeTaxCredit: estimate.business?.tradeTaxCreditBasis })
    // Flat rate: 1.900 € + 104,50 € Soli = 2.004,50 €. At the tariff the 7.600 € sit in the 42 % zone: 3.192 € more
    // tariff tax (51.440 − 48.248); the § 35 credit stays 17.864 € and the tax after it (33.576 €) below the Soli
    // Freigrenze, so 3.192 € is all. The flat rate stays, by 1.187,50 €.
    expect(check).toMatchObject({ statement: 'eindeutig', recommendation: 'abgeltung', flatRateTax: 2_004.5, personal: 3_192, delta: 1_187.5 })
  })
})

describe('2024: a weak year of the trade, the Kindergeld stays', () => {
  // Flat 1: 13.200 + 2.400 − 3.150 − 4.300 − 4.800 = 3.350 €. Flat 2: 8.400 + 1.800 − 2.150 − 3.900 − 4.500 = −350 €.
  const rentalEur = rentalResult(flat1, { umlagenEur: 2_400, costsEur: 3_150, interestEur: 4_300 }) + rentalResult({ ...flat2, werbungskosten: recorded(2_150) }, { umlagenEur: 1_800, costsEur: 2_150, interestEur: 3_900 })
  // § 11 GewStG: 46.900 − 24.500 = 22.400 € × 3,5 % = 784 €; × 425 % = 3.332 €.
  const gewst = tradeTaxReturn({ year: 2024, profitEur: 46_900, multiplierPercent: HEBESATZ_PERCENT })

  const input: MarriedEstimateInput = {
    year: 2024,
    a: { kind: 'selfEmployed', provision: provisionA },
    b: { kind: 'employee', grossWage: 18_000, wageTax: 1_020, soliWithheldEur: 0, socialSecurity: 3_771, commuteAllowance: 1_512, selfPaidHealthCare: 0, provision: provisionB },
    business: {
      a: { tradeEur: 46_900, tradeTax: [{ baseAmountEur: gewst.baseAmountEur, tradeTaxEur: gewst.tradeTaxEur }] },
      b: { selfEmployedEur: 39_368 },
    },
    children: 2,
    // § 32 Abs. 6 EStG 2024: 6.612 + 2.928 = 9.540 € a child; § 66 EStG: 250 € a month.
    childAllowanceEur: 2 * 9_540,
    childBenefit: 2 * 3_000,
    childAllowances: [{ allowanceEur: 9_540, childBenefitEur: 3_000 }, { allowanceEur: 9_540, childBenefitEur: 3_000 }],
    childrenProvision: { healthBasicEur: 960, careEur: 120, otherEur: 0 },
    rentalSurplus: rentalEur,
    donations: 1_200,
    // 1.800 € of capital income stay below the Sparer-Pauschbetrag of 2.000 €: nothing to tax.
    capitalIncomeEur: 0,
    churchTax: church,
    prepayments: { incomeTaxEur: 9_000 },
  }

  it('pins the assessment of the household', () => {
    expect(gewst).toMatchObject({ baseAmountEur: 784, tradeTaxEur: 3_332 })
    expect(rentalEur).toBe(3_000)
    const estimate = exact(estimateMarriedCouple(input))

    // Summe der Einkünfte: 46.900 + 39.368 + 16.488 + 3.000 = 105.756 €.
    expect(estimate.breakdown?.totalIncomeEur).toBe(105_756)
    // Provision: pension 13.674 € as in 2025; health 9.840 + 1.539 + 960 = 12.339 € less 61 €, care 2.160 + 324 + 120 = 2.604 € → 14.882 €.
    expect(estimate.breakdown?.provision).toMatchObject({ pensionEur: 13_674, basicEur: 14_882, totalEur: 28_556 })

    // Einkommen 105.756 − 28.556 − 1.200 = 76.000 €. Splitting tariff 2024: half 38.000 €, z = 2,0995:
    // (181,19 × 2,0995 + 2.397) × 2,0995 + 991,21 = 6.822,38 → 2 × 6.822 = 13.644 €. With the allowances of 19.080 €:
    // half 28.460 €, z = 1,1455 → 3.974,73 → 2 × 3.974 = 7.948 €. Child by child (§ 31 Satz 4 EStG): the first allowance
    // would save 13.644 − 10.714 = 2.930 €, less than its Kindergeld of 3.000 €, and so would the second: no allowance, zvE 76.000 €.
    expect(estimate.childAllowanceUsed).toBe(false)
    expect(estimate.taxableIncome).toEqual({ from: 76_000, to: 76_000 })
    expect(estimate.breakdown?.tariffTax).toEqual({ from: 13_644, to: 13_644 })

    // § 35: 4,0 × 784 = 3.136 € (below 3.332 €); Höchstbetrag 46.900 / 105.756 × 13.644 = 6.050,75 € → 3.136 €.
    expect(estimate.business?.tradeTaxCredit).toEqual({ from: 3_136, to: 3_136 })
    // 13.644 − 3.136 = 10.508 €; the Kindergeld is not added because the allowances were not deducted.
    expect(estimate.incomeTax).toEqual({ from: 10_508, to: 10_508 })

    // Soli and Kirchensteuer are measured as if the allowances had been deducted (§ 3 Abs. 2 SolZG, § 51a Abs. 2 EStG):
    // 7.948 € less § 35 (Höchstbetrag 46.900 / 105.756 × 7.948 = 3.524,72 € → 3.136 €) = 4.812 €, below the Freigrenze of 36.260 €.
    expect(estimate.solidaritaetszuschlag).toEqual({ from: 0, to: 0 })
    // A's share: Grundtarif 2024 on 46.900 + 3.000 = 49.900 € → 10.836 €; B's 39.368 + 16.488 = 55.856 € → 13.038 €.
    // 8 % of 7.948 × 10.836 / 23.874 = 288,59 → 288 €.
    expect(estimate.churchTax).toEqual({ kind: 'spanne', due: { from: 288, to: 288 }, withheld: 0, capOnApplication: false })

    // 1.020 + 9.000 − 10.508 − 288 = −776 €.
    expect(estimate.anrechnung).toBe(10_020)
    expect(estimate.result).toEqual({ from: -776, to: -776 })
  })
})
