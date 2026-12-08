import { describe, expect, it } from 'vitest'
import { splittingTariff } from '../../math/tarif'
import { exchangeRateEffect, extraThousand, marginalTaxShare, reductionWaterfall, savingPerHour, type ReductionInput } from './year-analysis'

describe('extraThousand (ADR-0126 §1)', () => {
  it('takes income tax at the splitting tariff, church tax at its rate and the person’s social rate', () => {
    const r = extraThousand({ year: 2025, filingType: 'zusammen', taxableIncome: 100_000, churchTaxFactor: 0.09, socialShare: 0.13, extraEur: 1000 })!
    // The splitting tariff at 100,000 € sits in zone 3 of § 32a EStG 2025: about 35.5 % at the margin.
    expect(r.incomeTaxEur).toBe(Math.round(splittingTariff(101_000, 0, 2025) - splittingTariff(100_000, 0, 2025)))
    expect(r.incomeTaxEur).toBeGreaterThan(350)
    expect(r.incomeTaxEur).toBeLessThan(360)
    expect(r.soliEur).toBe(0)
    expect(r.churchTaxEur).toBe(Math.round(r.incomeTaxEur * 0.09))
    expect(r.socialEur).toBe(130)
    expect(r.netEur).toBe(1000 - r.incomeTaxEur - r.churchTaxEur - 130)
    expect(marginalTaxShare(r)).toBeCloseTo((r.incomeTaxEur + r.churchTaxEur) / 1000, 5)
  })

  it('charges the Solidaritätszuschlag above the exemption limit and uses the basic tariff for a single return', () => {
    const r = extraThousand({ year: 2025, filingType: 'einzel', taxableIncome: 120_000, churchTaxFactor: 0, socialShare: 0, extraEur: 1000 })!
    expect(r.incomeTaxEur).toBe(420)
    expect(r.soliEur).toBeGreaterThan(0)
    expect(r.churchTaxEur).toBe(0)
  })

  it('has nothing for a year without a tariff', () => {
    expect(extraThousand({ year: 2019, filingType: 'einzel', taxableIncome: 50_000, churchTaxFactor: 0, socialShare: 0, extraEur: 1000 })).toBeNull()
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
  extraordinary: null,
  childAllowance: { allowanceEur: 9_600, childBenefitEur: 3_060 },
  splittingSaving: 2_500,
  reduction35a: { amount: 300, source: 'erklaerung' },
}

describe('reductionWaterfall (ADR-0126 §2)', () => {
  it('takes the deductions off in the order of the law and ends at the assessed tax', () => {
    const w = reductionWaterfall(base)!
    expect(w.steps.map((s) => s.key)).toEqual(['pauschbetrag', 'werbungskosten', 'vorsorge', 'kinderfreibetrag', 'splitting', 'steuerermaessigung'])
    expect(w.withoutReductionsEur - w.assessedTaxEur).toBe(w.steps.reduce((s, x) => s + x.amountEur, 0))
    expect(w.assessedTaxEur).toBe(40_000)
  })

  it('splits the Werbungskosten at the Pauschbetrag of each person', () => {
    const w = reductionWaterfall(base)!
    const tariff = (z: number) => splittingTariff(z, 0, 2025)
    // From the top: 150,000 + 9,600 + 5,000 + 4,770 above + 2,030 lump sum.
    const top = 150_000 + 9_600 + 5_000 + 4_770 + 2_030
    expect(w.steps[0]).toEqual({ key: 'pauschbetrag', amountEur: Math.round(tariff(top) - tariff(top - 2_030)), source: 'bescheid' })
    expect(w.steps[1]!.amountEur).toBe(Math.round(tariff(top - 2_030) - tariff(top - 6_800)))
  })

  it('nets the Kindergeld against the allowance and counts only entered items as entered saving', () => {
    const w = reductionWaterfall(base)!
    const child = w.steps.find((s) => s.key === 'kinderfreibetrag')!
    const tariff = (z: number) => splittingTariff(z, 0, 2025)
    expect(child.amountEur).toBe(Math.round(tariff(159_600) - tariff(150_000)) - 3_060)
    const entered = w.steps.filter((s) => ['werbungskosten', 'vorsorge', 'aussergewoehnlich', 'steuerermaessigung'].includes(s.key)).reduce((s, x) => s + x.amountEur, 0)
    expect(w.enteredSavingEur).toBe(entered)
  })

  it('leaves out steps that saved nothing and has nothing for a year without a tariff', () => {
    const w = reductionWaterfall({ ...base, provision: { amount: 0, source: 'bescheid' }, childAllowance: null, splittingSaving: null, reduction35a: null })!
    expect(w.steps.map((s) => s.key)).toEqual(['pauschbetrag', 'werbungskosten'])
    expect(reductionWaterfall({ ...base, year: 2019 })).toBeNull()
  })
})

describe('exchangeRateEffect (ADR-0126 §4)', () => {
  it('moves gross and contributions by the rate and taxes the difference at the margin', () => {
    expect(exchangeRateEffect({ grossChf: 100_000, socialChf: 13_000, rate: 1.065, previousRate: 1.045, marginalTaxShare: 0.4 })).toEqual({ grossEur: 2000, socialEur: 260, taxEur: 800, netEur: 940 })
  })

  it('is negative when the franc fell', () => {
    expect(exchangeRateEffect({ grossChf: 50_000, socialChf: 0, rate: 1.0, previousRate: 1.02, marginalTaxShare: 0.3 }).netEur).toBe(-700)
  })
})

describe('savingPerHour (ADR-0126 §6)', () => {
  it('needs a quarter of an hour, then divides by the hours', () => {
    expect(savingPerHour(900, 10)).toBeNull()
    expect(savingPerHour(900, 90)).toBe(600)
  })
})
