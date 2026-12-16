import { centsFromEuro } from '../common/cents'
import { describe, expect, it } from 'vitest'
import { homeOfficeAllowance, taxEstimateEmployee, taxEstimateCrossBorder, taxEstimatePensioner } from './tax-estimate'
import { estimateMarriedCouple } from './married-estimate'
import { incomeTax, progressionClauseTax } from '../math/tarif'

const EMPLOYED = {
  year: 2025,
  bruttoarbeitslohn: 48000,
  lohnsteuer: 7100,
  soliWithheldEur: 'derive-from-wage-tax' as const,
  sozialversicherung: 9850,
  commuterAllowance: 0,
  otherIncomeRelatedExpenses: 0,
  donations: 250,
  selfPaidKvPv: 0,
}

describe('wage replacement benefits in the estimate (§ 32b EStG, UX review K3)', () => {
  it('keeps the range and raises the tax by the progression clause instead of giving up', () => {
    const without = taxEstimateEmployee(EMPLOYED)
    const withBenefit = taxEstimateEmployee({ ...EMPLOYED, wageReplacementEur: 3000 })
    expect(without.kind).toBe('spanne')
    expect(withBenefit.kind).toBe('spanne')
    if (without.kind !== 'spanne' || withBenefit.kind !== 'spanne') return
    expect(withBenefit.incomeTax.from).toBeGreaterThan(without.incomeTax.from)
    expect(withBenefit.result.to).toBeLessThan(without.result.to)
    expect(withBenefit.taxableIncome).toEqual(without.taxableIncome)
  })

  it('applies the special rate of § 32b Abs. 2 to the taxable income', () => {
    // The wage of 48.000 € uses the 1.230 € lump sum up, so the whole benefit counts.
    const estimate = taxEstimateEmployee({ ...EMPLOYED, wageReplacementEur: 3000 })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.incomeTax.from).toBe(progressionClauseTax(estimate.taxableIncome.from, 3000, 2025))
    expect(estimate.incomeTax.to).toBe(progressionClauseTax(estimate.taxableIncome.to, 3000, 2025))
  })

  // BFH 25.9.2014, III R 61/12 (Leitsatz): the benefits are not reduced by the lump sum when Werbungskosten above it
  // were deducted from the wage. This test pinned the opposite reading until 2026-12-01.
  it('takes nothing of the lump sum off the benefit once actual Werbungskosten beat it (BFH III R 61/12)', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, commuterAllowance: 2000, wageReplacementEur: 3000 })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.incomeTax.from).toBe(progressionClauseTax(estimate.taxableIncome.from, 3000, 2025))
  })

  it('does not change the refund when home-office days stay below the lump sum (browser retest)', () => {
    const without = taxEstimateEmployee({ ...EMPLOYED, wageReplacementEur: 3000 })
    const withHomeOffice = taxEstimateEmployee({ ...EMPLOYED, commuterAllowance: 480, wageReplacementEur: 3000 })
    if (without.kind !== 'spanne' || withHomeOffice.kind !== 'spanne') throw new Error('expected ranges')
    expect(withHomeOffice.result).toEqual(without.result)
  })

  it('takes the unused rest of the lump sum off when the wage is smaller than it', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, bruttoarbeitslohn: 1000, lohnsteuer: 0, sozialversicherung: 200, wageReplacementEur: 3000 })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.incomeTax.from).toBe(progressionClauseTax(estimate.taxableIncome.from, 3000 - 230, 2025))
  })

  // R 32b Abs. 3 EStR: benefits repaid in the year come off the benefits received; a negative balance lowers the rate
  // (negativer Progressionsvorbehalt, H 32b Fall B). The caller passes the balance as a negative amount.
  it('lowers the tax when the year’s balance of benefits is a repayment, and reports the negative amount', () => {
    const without = taxEstimateEmployee(EMPLOYED)
    const repaid = taxEstimateEmployee({ ...EMPLOYED, wageReplacementEur: -3000 })
    if (without.kind !== 'spanne' || repaid.kind !== 'spanne') throw new Error('expected ranges')
    expect(repaid.incomeTax.from).toBeLessThan(without.incomeTax.from)
    expect(repaid.incomeTax.to).toBeLessThan(without.incomeTax.to)
    expect(repaid.taxableIncome).toEqual(without.taxableIncome)
    expect(repaid.breakdown?.progressionIncomeEur).toBe(-3000)
  })

  it('takes no unused lump sum off a repayment: the lump sum reduces benefits, it does not deepen a repayment', () => {
    const repaid = taxEstimateEmployee({ ...EMPLOYED, bruttoarbeitslohn: 1000, lohnsteuer: 0, sozialversicherung: 200, wageReplacementEur: -3000 })
    if (repaid.kind !== 'spanne') throw new Error('expected a range')
    expect(repaid.breakdown?.progressionIncomeEur).toBe(-3000)
  })

  it('applies to a Grenzgänger as well', () => {
    const base = {
      year: 2025,
      wageEur: 90000,
      withholdingTaxEur: 4000,
      retirementProvisionEur: 9000,
      otherProvisionEur: 1500,
      healthInsuranceEur: 3000,
      commuterAllowance: 0,
      donations: 0,
    }
    const without = taxEstimateCrossBorder(base)
    const withBenefit = taxEstimateCrossBorder({ ...base, wageReplacementEur: 5000 })
    if (without.kind !== 'spanne' || withBenefit.kind !== 'spanne') throw new Error('expected ranges')
    expect(withBenefit.incomeTax.from).toBeGreaterThan(without.incomeTax.from)
  })

  it('applies to a married couple on the splitting tariff', () => {
    const input = {
      year: 2025,
      a: { kind: 'employee' as const, grossWage: 48000, wageTax: 7100, socialSecurity: 9850, commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 'derive-from-wage-tax' as const },
      b: null,
      children: 0,
      childBenefit: 0,
      rentalSurplus: 0,
      donations: 0,
    }
    const without = estimateMarriedCouple(input)
    const withBenefit = estimateMarriedCouple({ ...input, wageReplacementEur: 12000 })
    if (without.kind !== 'spanne' || withBenefit.kind !== 'spanne') throw new Error('expected ranges')
    expect(withBenefit.incomeTax.from).toBeGreaterThan(without.incomeTax.from)
  })
})

describe('negativer Progressionsvorbehalt for a married couple (§ 32b Abs. 2 EStG, R 32b Abs. 3 EStR)', () => {
  it('lowers the splitting tax and reports the negative amount', () => {
    const input = {
      year: 2025,
      a: { kind: 'employee' as const, grossWage: 48000, wageTax: 7100, socialSecurity: 9850, commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 'derive-from-wage-tax' as const },
      b: null,
      children: 0,
      childBenefit: 0,
      rentalSurplus: 0,
      donations: 0,
    }
    const without = estimateMarriedCouple(input)
    const repaid = estimateMarriedCouple({ ...input, wageReplacementEur: -4000 })
    if (without.kind !== 'spanne' || repaid.kind !== 'spanne') throw new Error('expected ranges')
    expect(repaid.incomeTax.from).toBeLessThan(without.incomeTax.from)
    expect(repaid.breakdown?.progressionIncomeEur).toBe(-4000)
  })
})

describe('taxEstimatePensioner (Anlage R, UX review K3)', () => {
  const PENSIONER = {
    year: 2025,
    grossPensionEur: 18000,
    taxablePensionEur: 14040,
    donations: 0,
    selfPaidKvPv: 0,
  }

  it('estimates the tax on the taxable share less the 102 € lump sum, with nothing withheld', () => {
    const estimate = taxEstimatePensioner(PENSIONER)
    expect(estimate.kind).toBe('spanne')
    if (estimate.kind !== 'spanne') return
    expect(estimate.werbungskosten).toBe(102)
    expect(estimate.anrechnung).toBe(0)
    expect(estimate.result.from).toBeLessThanOrEqual(0)
    expect(estimate.result.to).toBeLessThanOrEqual(0)
  })

  it('deducts the statutory health and care insurance of pensioners (KVdR) as a range of the gross pension', () => {
    const estimate = taxEstimatePensioner(PENSIONER)
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    // 11 % and 13 % of 18.000 € (the KVdR band of the tax parameters).
    expect(estimate.provision).toEqual({ from: 1980, to: 2340 })
  })

  it('uses the self-paid contributions instead when the pensioner is insured privately', () => {
    const estimate = taxEstimatePensioner({ ...PENSIONER, selfPaidKvPv: 4200, privatelyInsured: true })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.provision).toEqual({ from: 4200, to: 4200 })
  })

  it('adds the own pension contributions and other insurance of a pensioner with a business (ADR-0101 §22)', () => {
    const estimate = taxEstimatePensioner({ ...PENSIONER, selfPaidKvPv: 4200, privatelyInsured: true, ownProvision: { pensionEur: 3000, otherEur: 500 } })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    // The basic insurance (4.200 €) already fills the 1.900 € cap: the other insurance adds nothing.
    expect(estimate.provision).toEqual({ from: 7200, to: 7200 })
    const small = taxEstimatePensioner({ ...PENSIONER, selfPaidKvPv: 1000, privatelyInsured: true, ownProvision: { pensionEur: 0, otherEur: 1500 } })
    if (small.kind !== 'spanne') throw new Error('expected a range')
    expect(small.provision).toEqual({ from: 1900, to: 1900 })
  })

  it('shows a back payment for a high pension', () => {
    const estimate = taxEstimatePensioner({ ...PENSIONER, grossPensionEur: 40000, taxablePensionEur: 33000 })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    // 33.000 − 102 lump sum − 11 % of 40.000 (4.400) − 36 Sonderausgaben-Pauschbetrag
    const zveHigh = 28462
    expect(estimate.result.from).toBe(-incomeTax(zveHigh, 2025))
    expect(estimate.result.to).toBeLessThan(0)
  })

  it('declines years without a tariff', () => {
    expect(taxEstimatePensioner({ ...PENSIONER, year: 2019 }).kind).toBe('nicht-moeglich')
  })
})

describe('edge branches of the new estimate paths', () => {
  const CROSS_BORDER = {
    year: 2025,
    wageEur: 90000,
    withholdingTaxEur: 4000,
    retirementProvisionEur: 9000,
    otherProvisionEur: 1500,
    healthInsuranceEur: 3000,
    commuterAllowance: 0,
    donations: 0,
  }

  it('declines a Grenzgänger year without a tariff', () => {
    expect(taxEstimateCrossBorder({ ...CROSS_BORDER, year: 2019 }).kind).toBe('nicht-moeglich')
  })

  it('counts nothing withheld as church tax for a Grenzgänger and a pensioner', () => {
    const church = { membership: { kind: 'member' as const, church: 'EV' as const }, state: 'BY' as const, postalCode: '80331', children: 0 }
    const crossBorder = taxEstimateCrossBorder({ ...CROSS_BORDER, churchTax: church as never })
    const pensioner = taxEstimatePensioner({ year: 2025, grossPensionEur: 40000, taxablePensionEur: 33000, donations: 0, selfPaidKvPv: 0, churchTax: church as never })
    for (const estimate of [crossBorder, pensioner]) {
      if (estimate.kind !== 'spanne') throw new Error('expected a range')
      if (estimate.churchTax?.kind === 'spanne') expect(estimate.churchTax.withheld).toBe(0)
    }
  })

  it('deducts a pensioner\'s medical costs above the reasonable burden without a children bracket', () => {
    const base = { year: 2025, grossPensionEur: 40000, taxablePensionEur: 33000, donations: 0, selfPaidKvPv: 0 }
    const without = taxEstimatePensioner(base)
    const withCosts = taxEstimatePensioner({ ...base, healthExpensesCent: centsFromEuro(6000) })
    if (without.kind !== 'spanne' || withCosts.kind !== 'spanne') throw new Error('expected ranges')
    expect(withCosts.taxableIncome.to).toBeLessThan(without.taxableIncome.to)
  })

  it('gives no home-office allowance for a year without parameters', () => {
    expect(homeOfficeAllowance(2019, 80)).toBe(0)
  })
})

describe('the progression income in the breakdown (for the Günstigerprüfung of the capital mask)', () => {
  it('names what the single estimate put under § 32b, and nothing without benefits', () => {
    const withBenefit = taxEstimateEmployee({ ...EMPLOYED, wageReplacementEur: 3000 })
    const without = taxEstimateEmployee(EMPLOYED)
    if (withBenefit.kind !== 'spanne' || without.kind !== 'spanne') throw new Error('expected ranges')
    expect(withBenefit.breakdown?.progressionIncomeEur).toBe(3000)
    expect(without.breakdown?.progressionIncomeEur).toBeUndefined()
  })

  it('names what the couple estimate put under § 32b', () => {
    const couple = estimateMarriedCouple({
      year: 2025,
      a: { kind: 'employee', grossWage: 48000, wageTax: 7100, socialSecurity: 9850, commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 'derive-from-wage-tax' },
      b: null,
      children: 0,
      childBenefit: 0,
      rentalSurplus: 0,
      donations: 0,
      wageReplacementEur: 2500,
    })
    if (couple.kind !== 'spanne') throw new Error('expected a range')
    expect(couple.breakdown?.progressionIncomeEur).toBe(2500)
  })
})

// The Bescheid-Abgleich's declared side reads the wage and the credit off the estimate's breakdown, so
// it cannot differ from what the estimate itself calculated (not a second, partial assembly).
describe('the wage and the credited wage tax per person in the breakdown', () => {
  const CROSS = { year: 2025, wageEur: 90_000, withholdingTaxEur: 4_000, retirementProvisionEur: 9_000, otherProvisionEur: 1_500, healthInsuranceEur: 3_000, commuterAllowance: 0, donations: 0 }

  it('counts the German and the Swiss wage of one year together, and credits both taxes', () => {
    const estimate = taxEstimateCrossBorder({ ...CROSS, germanWage: { gross: 20_000, wageTax: 2_500, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 4_000 } })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.breakdown?.persons?.[0]).toMatchObject({ grossWageEur: 110_000, wageTaxEur: 6_500 })
  })

  it('names the wage and the withheld tax of an employee, without the prepayments in the credit', () => {
    const estimate = taxEstimateEmployee({ ...EMPLOYED, prepayments: { incomeTaxEur: 9_000 }, business: { selfEmployedEur: 0, tradeEur: 0 } as never })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.breakdown?.persons?.[0]).toMatchObject({ grossWageEur: 48_000, wageTaxEur: 7_100 })
  })

  it('names no wage for a pensioner', () => {
    const estimate = taxEstimatePensioner({ year: 2025, grossPensionEur: 20_000, taxablePensionEur: 15_000, selfPaidKvPv: 0, donations: 0, privatelyInsured: false } as never)
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.breakdown?.persons?.[0]?.grossWageEur).toBeUndefined()
  })

  it('names each spouse their wage and wage tax, the Soli left out of the credit', () => {
    const estimate = estimateMarriedCouple({
      year: 2025,
      a: { kind: 'mixed', grossWage: 70_000, wageTax: 15_000, socialSecurity: 14_000, wageEur: 21_000, swissWithholdingEur: 940, pensionContributionsEur: 1_400, otherProvisionEur: 280, commuteAllowance: 3_000, selfPaidHealthCare: 0, soliWithheldEur: 300 },
      b: { kind: 'employee', grossWage: 48_000, wageTax: 10_420, socialSecurity: 10_008, commuteAllowance: 550, selfPaidHealthCare: 0, soliWithheldEur: 100 },
      children: 0,
      childBenefit: 0,
      rentalSurplus: 0,
      donations: 0,
    })
    if (estimate.kind !== 'spanne') throw new Error('expected a range')
    expect(estimate.breakdown?.persons?.[0]).toMatchObject({ grossWageEur: 91_000, wageTaxEur: 15_940 })
    expect(estimate.breakdown?.persons?.[1]).toMatchObject({ grossWageEur: 48_000, wageTaxEur: 10_420 })
  })
})
