import { describe, expect, it } from 'vitest'
import { incomeTax, splittingTariff } from '../../math/tarif'
import type { PersonProvision } from '../provision'
import { exchangeRateEffect, extraThousand, marginalSocial, provisionOnExtraGross, reductionWaterfall, savingPerHour, tariffExplainsAssessedTax, type ReductionInput } from './year-analysis'

describe('extraThousand (ADR-0126 §1)', () => {
  it('takes income tax at the splitting tariff, church tax at its rate and the person’s social rate', () => {
    const r = extraThousand({ year: 2025, filingType: 'zusammen', taxableIncome: 100_000, churchTaxFactor: 0.09, social: { eur: 130, basis: 'grenzen' }, provisionDeductionEur: null, extraEur: 1000 })!
    // The splitting tariff at 100,000 € sits in zone 3 of § 32a EStG 2025: about 35.5 % at the margin.
    expect(r.incomeTaxEur).toBe(Math.round(splittingTariff(101_000, 0, 2025) - splittingTariff(100_000, 0, 2025)))
    expect(r.incomeTaxEur).toBeGreaterThan(350)
    expect(r.incomeTaxEur).toBeLessThan(360)
    expect(r.soliEur).toBe(0)
    expect(r.churchTaxEur).toBe(Math.round(r.incomeTaxEur * 0.09))
    expect(r.socialEur).toBe(130)
    expect(r.socialBasis).toBe('grenzen')
    expect(r.netEur).toBe(1000 - r.incomeTaxEur - r.churchTaxEur - 130)
  })

  it('charges the Solidaritätszuschlag above the exemption limit and uses the basic tariff for a single return', () => {
    const r = extraThousand({ year: 2025, filingType: 'einzel', taxableIncome: 120_000, churchTaxFactor: 0, social: { eur: 0, basis: 'durchschnitt' }, provisionDeductionEur: null, extraEur: 1000 })!
    expect(r.incomeTaxEur).toBe(420)
    expect(r.soliEur).toBeGreaterThan(0)
    expect(r.churchTaxEur).toBe(0)
  })

  it('has nothing for a year without a tariff', () => {
    expect(extraThousand({ year: 2019, filingType: 'einzel', taxableIncome: 50_000, churchTaxFactor: 0, social: { eur: 0, basis: 'durchschnitt' }, provisionDeductionEur: null, extraEur: 1000 })).toBeNull()
  })

  it('does not tax the part the higher Vorsorgeaufwendungen take off', () => {
    const base = { year: 2025, filingType: 'einzel' as const, taxableIncome: 50_000, churchTaxFactor: 0, social: { eur: 200, basis: 'grenzen' as const }, extraEur: 1000 }
    const r = extraThousand({ ...base, provisionDeductionEur: 190 })!
    expect(r.incomeTaxEur).toBe(Math.round(incomeTax(50_810, 2025) - incomeTax(50_000, 2025)))
    expect(r.incomeTaxEur).toBeLessThan(extraThousand({ ...base, provisionDeductionEur: null })!.incomeTaxEur)
    expect(r.provisionDeductionEur).toBe(190)
    expect(r.netEur).toBe(1000 - r.incomeTaxEur - r.soliEur - 200)
  })
})

describe('provisionOnExtraGross (ADR-0126 §2)', () => {
  /** A statutory employee: RV 9.3 %, KV 8 %, PV 1.8 %, AV 1.3 % of the wage up to the ceilings. */
  const lines = (gross: number): PersonProvision => {
    const pension = Math.min(gross, 96_600)
    const health = Math.min(gross, 66_150)
    return { pensionOwnEur: pension * 0.093, pensionEmployerEur: pension * 0.093, healthBasicEur: health * 0.08, healthWithSickPayEur: health * 0.08, careEur: health * 0.018, employerSubsidyEur: 0, otherEur: pension * 0.013, reducedOtherCap: true }
  }
  const ceilings = { healthCeiling: 66_150, pensionCeiling: 96_600 }
  const on = (gross: number, withCeilings: typeof ceilings | null = ceilings) => provisionOnExtraGross({ year: 2025, extraEur: 1000, persons: [lines(gross)], index: 0, growth: { kind: 'german', grossEur: gross, ceilings: withCeilings } })

  it('adds the pension share, health less the Krankengeld cut and care below both ceilings', () => {
    // 93 € pension, 80 € health less 4 %, 18 € care; the unemployment insurance finds no room under the cap.
    expect(Math.abs(on(60_000) - (93 + 80 * 0.96 + 18))).toBeLessThanOrEqual(1)
  })

  it('adds only the pension share between the ceilings and nothing above them', () => {
    expect(Math.abs(on(80_000) - 93)).toBeLessThanOrEqual(1)
    expect(on(120_000)).toBe(0)
  })

  it('lets every line grow with the wage when the year has no ceilings on record', () => {
    expect(on(120_000, null)).toBeGreaterThan(0)
  })

  it('counts AHV and IV of a Swiss wage as basic pension and leaves the other lines', () => {
    const swiss: PersonProvision = { pensionOwnEur: 9_000, pensionEmployerEur: 9_000, healthBasicEur: 4_000, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: 1_500, reducedOtherCap: false }
    const more = provisionOnExtraGross({ year: 2025, extraEur: 1000, persons: [swiss, lines(40_000)], index: 0, growth: { kind: 'swiss', pensionRate: 0.0505 } })
    expect(Math.abs(more - 50.5)).toBeLessThanOrEqual(1)
  })

  it('is nothing without the person’s lines', () => {
    expect(provisionOnExtraGross({ year: 2025, extraEur: 1000, persons: [], index: 0, growth: { kind: 'swiss', pensionRate: 0.0505 } })).toBe(0)
  })
})

describe('marginalSocial (ADR-0126 §2)', () => {
  const german = { healthCeiling: 66_150, pensionCeiling: 96_600, pensionAndUnemploymentShare: 0.106 }
  const input = { extraEur: 1000, averageShare: 0.2, german, swiss: null }

  it('charges a German wage its own rate below the health ceiling', () => {
    expect(marginalSocial({ ...input, grossEur: 50_000 })).toEqual({ eur: 200, basis: 'grenzen' })
  })

  it('charges only RV and AV between the ceilings and nothing above the pension ceiling', () => {
    expect(marginalSocial({ ...input, grossEur: 80_000 })).toEqual({ eur: 106, basis: 'grenzen' })
    expect(marginalSocial({ ...input, grossEur: 120_000 })).toEqual({ eur: 0, basis: 'grenzen' })
  })

  it('splits the extra wage where it crosses a ceiling', () => {
    // 400 € below the health ceiling at 20 %, 600 € above it at 10.6 %.
    expect(marginalSocial({ ...input, grossEur: 65_750 }).eur).toBe(Math.round(400 * 0.2 + 600 * 0.106))
    // 250 € below the pension ceiling at 10.6 %, the rest free.
    expect(marginalSocial({ ...input, grossEur: 96_350 }).eur).toBe(Math.round(250 * 0.106))
  })

  it('charges a Swiss wage its own rate, without the ALV once over its highest insured wage', () => {
    const swiss = { grossChf: 100_000, alvMaxWageChf: 148_200, alvEmployeeRate: 0.011 }
    expect(marginalSocial({ ...input, german: null, swiss, grossEur: 95_000, averageShare: 0.12 })).toEqual({ eur: 120, basis: 'grenzen' })
    const above = marginalSocial({ ...input, german: null, swiss: { ...swiss, grossChf: 200_000 }, grossEur: 190_000, averageShare: 0.12 })
    expect(above.eur).toBe(Math.round(1000 * (0.12 - (0.011 * 148_200) / 200_000)))
  })

  it('falls back to the average rate without ceilings on record, and says so', () => {
    expect(marginalSocial({ ...input, german: null, grossEur: 120_000 })).toEqual({ eur: 200, basis: 'durchschnitt' })
  })
})

const base: ReductionInput = {
  year: 2025,
  filingType: 'zusammen',
  taxableIncome: 150_000,
  assessedTax: 40_000,
  workExpenses: [
    { amount: 6_000, lumpSum: 1_230 },
    { amount: 800, lumpSum: 1_230 },
  ],
  workExpensesSource: 'bescheid',
  provision: { amount: 5_000, source: 'bescheid' },
  specialExpenses: { amount: 1_000, source: 'bescheid' },
  extraordinary: null,
  childAllowance: { allowanceEur: 9_600, childBenefitEur: 3_060 },
  splittingSaving: 2_500,
  reduction35a: { amount: 300, source: 'erklaerung' },
}

describe('reductionWaterfall (ADR-0126 §2)', () => {
  it('takes the deductions off in the order of the law and ends at the assessed tax', () => {
    const w = reductionWaterfall(base)!
    expect(w.steps.map((s) => s.key)).toEqual(['pauschbetrag', 'werbungskosten', 'vorsorge', 'sonderausgaben', 'kinderfreibetrag', 'splitting', 'steuerermaessigung'])
    expect(w.withoutReductionsEur - w.assessedTaxEur).toBe(w.steps.reduce((s, x) => s + x.amountEur, 0))
    expect(w.assessedTaxEur).toBe(40_000)
  })

  it('splits the Werbungskosten at the Pauschbetrag of each person', () => {
    const w = reductionWaterfall(base)!
    const tariff = (z: number) => splittingTariff(z, 0, 2025)
    // From the top: 150,000 + 9,600 + 1,000 + 5,000 + 4,770 above + 2,030 lump sum.
    const top = 150_000 + 9_600 + 1_000 + 5_000 + 4_770 + 2_030
    expect(w.steps[0]).toEqual({ key: 'pauschbetrag', amountEur: Math.round(tariff(top) - tariff(top - 2_030)), source: 'bescheid' })
    expect(w.steps[1]!.amountEur).toBe(Math.round(tariff(top - 2_030) - tariff(top - 6_800)))
  })

  it('nets the Kindergeld against the allowance and counts only entered items as entered saving: not the Vorsorge off the wage statement', () => {
    const w = reductionWaterfall(base)!
    const child = w.steps.find((s) => s.key === 'kinderfreibetrag')!
    const tariff = (z: number) => splittingTariff(z, 0, 2025)
    expect(child.amountEur).toBe(Math.round(tariff(159_600) - tariff(150_000)) - 3_060)
    const entered = w.steps.filter((s) => ['werbungskosten', 'sonderausgaben', 'aussergewoehnlich', 'steuerermaessigung'].includes(s.key)).reduce((s, x) => s + x.amountEur, 0)
    expect(w.enteredSavingEur).toBe(entered)
    expect(w.steps.find((s) => s.key === 'vorsorge')!.amountEur).toBeGreaterThan(0)
  })

  it('leaves out steps that saved nothing and has nothing for a year without a tariff', () => {
    const w = reductionWaterfall({ ...base, provision: { amount: 0, source: 'bescheid' }, specialExpenses: null, childAllowance: null, splittingSaving: null, reduction35a: null })!
    expect(w.steps.map((s) => s.key)).toEqual(['pauschbetrag', 'werbungskosten'])
    expect(reductionWaterfall({ ...base, year: 2019 })).toBeNull()
  })
})

describe('tariffExplainsAssessedTax (ADR-0126 §4)', () => {
  const tariffTax = splittingTariff(150_000, 0, 2025)
  it('holds when the tariff, plus the Kindergeld and less § 35a, gives the assessed tax within rounding', () => {
    expect(tariffExplainsAssessedTax({ ...base, assessedTax: tariffTax + 3_060 - 300 })).toBe(true)
    expect(tariffExplainsAssessedTax({ ...base, assessedTax: tariffTax + 3_060 - 300 + 10 })).toBe(true)
    expect(tariffExplainsAssessedTax({ ...base, childAllowance: null, reduction35a: null, assessedTax: tariffTax })).toBe(true)
  })

  it('fails when something else moved the tax (Progressionsvorbehalt, capital income), and for a year without a tariff', () => {
    expect(tariffExplainsAssessedTax({ ...base, assessedTax: tariffTax + 3_060 - 300 + 900 })).toBe(false)
    expect(tariffExplainsAssessedTax({ ...base, year: 2019 })).toBe(false)
  })
})

describe('exchangeRateEffect (ADR-0126 §5)', () => {
  const rateYear = { year: 2025, filingType: 'einzel' as const, taxableIncome: 50_000, churchTaxFactor: 0, grossChf: 100_000, socialChf: 13_000, pensionChf: 8_000 }

  it('moves gross and contributions by the rate and takes the tax from the tariff, not a marginal rate', () => {
    const r = exchangeRateEffect({ ...rateYear, rate: 1.065, previousRate: 1.045 })!
    // 92,000 CHF of the wage are taxed (the basic pension contributions are deducted): 1,840 € more at this rate.
    const tax = Math.round(incomeTax(50_000, 2025) - incomeTax(50_000 - 1_840, 2025))
    expect(r).toEqual({ grossEur: 2000, socialEur: 260, taxEur: tax, netEur: 2000 - 260 - tax })
  })

  it('is negative when the franc fell', () => {
    const r = exchangeRateEffect({ ...rateYear, socialChf: 0, pensionChf: 0, grossChf: 50_000, rate: 1.0, previousRate: 1.02 })!
    expect(r.grossEur).toBe(-1000)
    expect(r.taxEur).toBe(Math.round(incomeTax(50_000, 2025) - incomeTax(51_000, 2025)))
    expect(r.netEur).toBe(-1000 - r.taxEur)
  })

  it('adds the Solidaritätszuschlag above its limit, church tax at its rate, and has nothing for a year without a tariff', () => {
    expect(exchangeRateEffect({ ...rateYear, taxableIncome: 120_000, rate: 1.065, previousRate: 1.045 })!.taxEur).toBeGreaterThan(Math.round(incomeTax(120_000, 2025) - incomeTax(120_000 - 1_840, 2025)))
    const plain = exchangeRateEffect({ ...rateYear, rate: 1.065, previousRate: 1.045 })!
    const church = exchangeRateEffect({ ...rateYear, churchTaxFactor: 0.09, rate: 1.065, previousRate: 1.045 })!
    expect(church.taxEur).toBe(plain.taxEur + Math.round(plain.taxEur * 0.09))
    expect(exchangeRateEffect({ ...rateYear, year: 2019, rate: 1.065, previousRate: 1.045 })).toBeNull()
  })
})

describe('savingPerHour (ADR-0126 §6)', () => {
  it('needs a quarter of an hour, then divides by the hours', () => {
    expect(savingPerHour(900, 10)).toBeNull()
    expect(savingPerHour(900, 90)).toBe(600)
  })
})
