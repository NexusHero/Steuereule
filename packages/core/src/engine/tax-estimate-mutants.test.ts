// Pins the parts of the estimate that mutation testing (Stryker, packages/core/stryker.config.json) showed no test
// noticed when they changed: a sign flipped, a max turned into a min, a whole path (a self-employed person with a
// job) never run. Each expected value is worked out in the comment beside it.
import { describe, expect, it } from 'vitest'
import type { PersonProvision } from '../domains/provision'
import { soliExemptionLimits, solidaritaetszuschlag } from '../math/tarif'
import { lossesOfYear } from './business-income'
import { homeOfficeAllowance, taxEstimateCrossBorder, taxEstimateEmployee, taxEstimatePensioner, taxEstimateSelfEmployed, type TaxEstimate } from './tax-estimate'

const YEAR = 2025
const soli = (tax: number) => solidaritaetszuschlag(tax, soliExemptionLimits(YEAR).single)

function spanne(estimate: TaxEstimate) {
  if (estimate.kind !== 'spanne') throw new Error(`expected an estimate, got ${estimate.reason}`)
  return estimate
}

const employee = {
  year: YEAR,
  bruttoarbeitslohn: 90_000,
  lohnsteuer: 30_000,
  soliWithheldEur: 'derive-from-wage-tax' as const,
  sozialversicherung: 10_000,
  commuterAllowance: 0,
  otherIncomeRelatedExpenses: 0,
  donations: 0,
  selfPaidKvPv: 0,
}

const noProvision: PersonProvision = {
  pensionOwnEur: 0,
  pensionEmployerEur: 0,
  healthBasicEur: 0,
  healthWithSickPayEur: 0,
  careEur: 0,
  employerSubsidyEur: 0,
  otherEur: 0,
  reducedOtherCap: false,
}

describe('employee estimate — values no test pinned before', () => {
  it('self-paid health and care insurance raise both ends of the provision', () => {
    // 91 % and 93 % of 10.000 € social security, plus 500 € paid outside the wage.
    expect(spanne(taxEstimateEmployee({ ...employee, selfPaidKvPv: 500 })).provision).toEqual({ from: 9_600, to: 9_800 })
  })

  it('the withheld Soli counts as already paid', () => {
    // 30.000 € wage tax carries a Soli above the exemption limit; the result credits wage tax and its Soli.
    const e = spanne(taxEstimateEmployee(employee))
    expect(soli(30_000)).toBeGreaterThan(0)
    // In whole cents: the same sum in floating point comes out as 8354.460000000001.
    const cents = (eur: number) => Math.round(eur * 100)
    expect(cents(e.result.to)).toBe(cents(30_000) - cents(e.incomeTax.from) + cents(soli(30_000)) - cents(e.solidaritaetszuschlag.from))
    expect(cents(e.result.from)).toBe(cents(30_000) - cents(e.incomeTax.to) + cents(soli(30_000)) - cents(e.solidaritaetszuschlag.to))
    expect(e.result.to).toBe(cents(e.result.to) / 100)
  })

  it('progression clause: actual Werbungskosten above the lump sum leave nothing of it for the benefits', () => {
    // Commuting 800 € + other 700 € = 1.500 € > 1.230 €: the wage deducts the actual costs, and the benefits count
    // in full: 10.000 €. BFH, Urteil vom 25.9.2014, III R 61/12 (BStBl II 2015, 182), Leitsatz: „Zur Berechnung des Progressionsvorbehalts sind steuerfreie Leistungen nach § 32b Abs. 1 Satz 1 Nr. 1 Buchst. j EStG –hier: Elterngeld– nicht um den Arbeitnehmer-Pauschbetrag zu vermindern, wenn bei der Ermittlung der Einkünfte aus nichtselbständiger Arbeit den Pauschbetrag übersteigende Werbungskosten abgezogen wurden.“
    // (Read 2026-12-01 at https://www.steuerschroeder.de/steuer/iii-r-61-12-progressionsvorbehalt-und-arbeitnehmer-pauschbetrag/,
    // which reproduces the decision.)
    const e = spanne(taxEstimateEmployee({ ...employee, commuterAllowance: 800, otherIncomeRelatedExpenses: 700, wageReplacementEur: 10_000 }))
    expect(e.breakdown?.progressionIncomeEur).toBe(10_000)
  })

  it('progression clause: a lump sum the wage does not use up is left for the benefits', () => {
    // A wage of 800 € uses 800 € of the 1.230 € lump sum (§ 9a Satz 2 EStG); the other 430 € reduce the benefits.
    const e = spanne(taxEstimateEmployee({ ...employee, bruttoarbeitslohn: 800, lohnsteuer: 0, sozialversicherung: 0, wageReplacementEur: 10_000 }))
    expect(e.breakdown?.progressionIncomeEur).toBe(9_570)
  })

  it('progression clause: Werbungskosten above the lump sum leave nothing of it for the benefits, also with a small wage', () => {
    // Wage 1.000 €, actual costs 1.500 € > 1.230 €: the wage deducts the actual costs (a loss of 500 €), and the
    // benefits count in full. Under the rule for a small wage alone, 230 € of the lump sum would be left over.
    const e = spanne(taxEstimateEmployee({ ...employee, bruttoarbeitslohn: 1_000, lohnsteuer: 0, sozialversicherung: 0, commuterAllowance: 1_500, wageReplacementEur: 10_000 }))
    expect(e.breakdown?.progressionIncomeEur).toBe(10_000)
  })

  it('progression clause: Werbungskosten equal to the lump sum are not above it, so a small wage leaves the rest', () => {
    // Costs of exactly 1.230 € do not exceed the lump sum (BFH III R 61/12 speaks of "übersteigende" costs): the wage
    // of 800 € uses 800 € of it, and 430 € come off the benefits: 10.000 − 430 = 9.570 €.
    const e = spanne(taxEstimateEmployee({ ...employee, bruttoarbeitslohn: 800, lohnsteuer: 0, sozialversicherung: 0, commuterAllowance: 1_230, wageReplacementEur: 10_000 }))
    expect(e.breakdown?.progressionIncomeEur).toBe(9_570)
  })

  it('progression clause: actual Werbungskosten equal to the lump sum leave nothing of it to the benefits', () => {
    // 1.230 € is not above the lump sum, so the wage uses the lump sum up to its own amount (all of it here).
    const e = spanne(taxEstimateEmployee({ ...employee, commuterAllowance: 1_230, wageReplacementEur: 10_000 }))
    expect(e.breakdown?.progressionIncomeEur).toBe(10_000)
  })

  it('the breakdown names the tariff tax before § 35a and what § 35a took off', () => {
    const e = spanne(taxEstimateEmployee({ ...employee, householdReductionEur: 500 }))
    expect(e.breakdown?.householdReductionEur).toBe(500)
    expect(e.breakdown?.tariffTax).toEqual({ from: e.incomeTax.from + 500, to: e.incomeTax.to + 500 })
  })

  it('an unsupported year is refused with its reason, for every kind of estimate', () => {
    const refused = { kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' }
    expect(taxEstimateEmployee({ ...employee, year: 2021 })).toEqual(refused)
    expect(taxEstimatePensioner({ year: 2021, grossPensionEur: 20_000, taxablePensionEur: 16_000, donations: 0, selfPaidKvPv: 0 })).toEqual(refused)
    expect(
      taxEstimateCrossBorder({ year: 2021, wageEur: 80_000, withholdingTaxEur: 3_600, retirementProvisionEur: 0, otherProvisionEur: 0, healthInsuranceEur: 0, commuterAllowance: 0, donations: 0 }),
    ).toEqual(refused)
    expect(taxEstimateSelfEmployed({ year: 2021, business: { selfEmployedEur: 50_000 }, provision: noProvision, donations: 0 })).toEqual(refused)
  })
})

describe('cross-border (Grenzgänger CH) estimate', () => {
  const crossBorder = {
    year: YEAR,
    wageEur: 80_000,
    withholdingTaxEur: 3_600,
    retirementProvisionEur: 4_000,
    otherProvisionEur: 0,
    healthInsuranceEur: 2_000,
    commuterAllowance: 3_000,
    donations: 0,
  }

  it('the actual commuting costs beat the lump sum', () => {
    expect(spanne(taxEstimateCrossBorder(crossBorder)).werbungskosten).toBe(3_000)
  })

  it('a German wage of the same year adds 91–93 % of its social security to the provision', () => {
    // 4.000 + 2.000 + 91 % of 5.000 = 10.550; 4.000 + 2.000 (other capped at the health insurance) + 93 % = 10.650.
    const e = spanne(taxEstimateCrossBorder({ ...crossBorder, germanWage: { gross: 40_000, wageTax: 12_000, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 5_000 } }))
    expect(e.provision).toEqual({ from: 10_550, to: 10_650 })
  })

  it('the Soli withheld from the German wage counts as already paid', () => {
    const german = { gross: 40_000, wageTax: 30_000, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 5_000 }
    const e = spanne(taxEstimateCrossBorder({ ...crossBorder, germanWage: german }))
    const credited = 3_600 + 30_000
    expect(e.result.to).toBe(credited - e.incomeTax.from + soli(30_000) - e.solidaritaetszuschlag.from)
  })

  it('progression clause: the German and the Swiss wage together use up the lump sum', () => {
    // Commuting 500 € is below the lump sum, so the wages use the lump sum up to their amount (120.000 €): none is
    // left for the benefits, which count in full.
    const e = spanne(
      taxEstimateCrossBorder({ ...crossBorder, wageEur: 30_000, commuterAllowance: 500, wageReplacementEur: 10_000, germanWage: { gross: 40_000, wageTax: 8_000, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 5_000 } }),
    )
    expect(e.breakdown?.progressionIncomeEur).toBe(10_000)
  })
})

describe('pensioner estimate', () => {
  it('self-paid health and care insurance come on top of the statutory share of the pension', () => {
    // 11 % and 13 % of 20.000 € = 2.200 / 2.600 €, plus 300 € paid outside the pension.
    const e = spanne(taxEstimatePensioner({ year: YEAR, grossPensionEur: 20_000, taxablePensionEur: 16_000, donations: 0, selfPaidKvPv: 300 }))
    expect(e.provision).toEqual({ from: 2_500, to: 2_900 })
  })
})

describe('self-employed estimate with a job beside the business', () => {
  const base = { year: YEAR, business: { selfEmployedEur: 30_000 }, provision: noProvision, donations: 0 }

  it('the wage adds its income, 91–93 % of its social security, its wage tax and that Soli', () => {
    const wage = { gross: 60_000, wageTax: 30_000, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 10_000, workExpensesEur: 0 }
    const e = spanne(taxEstimateSelfEmployed({ ...base, wage }))
    expect(e.provision).toEqual({ from: 9_100, to: 9_300 })
    expect(e.werbungskosten).toBe(1_230)
    expect(e.anrechnung).toBe(30_000)
    expect(e.result.to).toBe(30_000 + soli(30_000) - e.incomeTax.from - e.solidaritaetszuschlag.from)
    expect(e.breakdown?.persons?.[0]).toMatchObject({ grossWageEur: 60_000, wageTaxEur: 30_000 })
  })

  it('actual Werbungskosten above the lump sum are deducted in full', () => {
    const e = spanne(taxEstimateSelfEmployed({ ...base, wage: { gross: 60_000, wageTax: 10_000, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 10_000, workExpensesEur: 2_000 } }))
    expect(e.werbungskosten).toBe(2_000)
  })

  it('the lump sum comes off only up to a small wage (§ 9a Satz 2 EStG)', () => {
    const e = spanne(taxEstimateSelfEmployed({ ...base, wage: { gross: 800, wageTax: 0, soliWithheldEur: 'derive-from-wage-tax' as const, socialSecurity: 0, workExpensesEur: 0 } }))
    expect(e.werbungskosten).toBe(800)
  })

  it('without a job the breakdown names no wage', () => {
    const e = spanne(taxEstimateSelfEmployed(base))
    expect(e.werbungskosten).toBe(0)
    expect(e.breakdown?.persons?.[0]).not.toHaveProperty('grossWageEur')
  })
})

describe('losses and prepayments without a business', () => {
  it('a loss carry-forward alone brings the business block, with the single person’s § 10d limits', () => {
    // Gross wage 3.001.230 € less the lump sum = 3.000.000 €. With 2.500.000 € carried forward the single and the
    // joint limits of § 10d Abs. 2 give different deductions, so the estimate must have used the single one.
    const losses = { carriedForwardEur: 2_500_000 }
    const e = spanne(taxEstimateEmployee({ ...employee, bruttoarbeitslohn: 3_001_230, losses }))
    expect(lossesOfYear(YEAR, false, 3_000_000, losses)).not.toEqual(lossesOfYear(YEAR, true, 3_000_000, losses))
    expect(e.business).toMatchObject({ selfEmployedEur: 0, tradeEur: 0, gdeEur: 3_000_000, losses: lossesOfYear(YEAR, false, 3_000_000, losses) })
  })

  it('prepayments alone bring the business block too', () => {
    const e = spanne(taxEstimateEmployee({ ...employee, prepayments: { incomeTaxEur: 1_000 } }))
    expect(e.business).toMatchObject({ selfEmployedEur: 0, tradeEur: 0 })
    expect(e.anrechnung).toBe(31_000)
  })
})

describe('homeOfficeAllowance', () => {
  it('is 0 for an unsupported year and for days that are not a number', () => {
    expect(homeOfficeAllowance(2021, 100)).toBe(0)
    expect(homeOfficeAllowance(YEAR, Number.NaN)).toBe(0)
    expect(homeOfficeAllowance(YEAR, 100)).toBe(600)
  })
})
