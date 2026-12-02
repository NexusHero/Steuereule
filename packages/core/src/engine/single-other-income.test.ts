import { describe, expect, it } from 'vitest'
import { taxEstimateCrossBorder, taxEstimateEmployee, taxEstimatePensioner, taxEstimateSelfEmployed, type TaxEstimate } from './tax-estimate'
import { singleFlatRateCapital } from '../domains/capital'
import { incomeTax } from '../math/tarif'
import type { PersonProvision } from '../domains/provision'

// A single person's rental surplus is part of the Summe der Einkünfte (§ 2 Abs. 1 Satz 1 Nr. 6, § 21 EStG),
// and capital income the return declares bears the flat rate on top of the tariff (§ 32d Abs. 1 EStG). Until
// 2026-12-02 only the couple's estimate counted either; a single person's refund came out too high.

function range(estimate: TaxEstimate) {
  if (estimate.kind !== 'spanne') throw new Error(`expected a range, got ${estimate.kind}`)
  return estimate
}

const employee = {
  year: 2025,
  bruttoarbeitslohn: 60_000,
  lohnsteuer: 11_000,
  soliWithheldEur: 0,
  sozialversicherung: 12_000,
  commuterAllowance: 0,
  otherIncomeRelatedExpenses: 0,
  donations: 0,
  selfPaidKvPv: 0,
} as const

describe('single estimate: rental surplus (§ 21 EStG)', () => {
  const plain = range(taxEstimateEmployee(employee))

  it('adds the surplus to the income and taxes it at the tariff', () => {
    const withRent = range(taxEstimateEmployee({ ...employee, rentalSurplusEur: 6_000 }))

    expect(withRent.taxableIncome).toEqual({ from: plain.taxableIncome.from + 6_000, to: plain.taxableIncome.to + 6_000 })
    expect(withRent.incomeTax.to).toBe(incomeTax(plain.taxableIncome.to + 6_000, 2025))
    expect(withRent.breakdown?.totalIncomeEur).toBe(plain.breakdown!.totalIncomeEur + 6_000)
    expect(withRent.breakdown?.rentalSurplusEur).toBe(6_000)
    // More tax and nothing more withheld: the refund falls by exactly the additional tax.
    expect(plain.result.from - withRent.result.from).toBe(withRent.incomeTax.to - plain.incomeTax.to)
    expect(plain.result.from - withRent.result.from).toBeGreaterThan(1_900)
  })

  it('offsets a rental loss against the wage (§ 2 Abs. 3 EStG)', () => {
    const withLoss = range(taxEstimateEmployee({ ...employee, rentalSurplusEur: -3_000 }))

    expect(withLoss.taxableIncome.to).toBe(plain.taxableIncome.to - 3_000)
    expect(withLoss.result.to).toBeGreaterThan(plain.result.to)
    expect(withLoss.breakdown?.rentalSurplusEur).toBe(-3_000)
  })

  it('leaves the estimate as it was without a surplus', () => {
    expect(range(taxEstimateEmployee({ ...employee, rentalSurplusEur: 0 }))).toEqual(plain)
  })

  it('counts for a pensioner, a cross-border commuter and a self-employed person alike', () => {
    const pensioner = { year: 2025, grossPensionEur: 24_000, taxablePensionEur: 19_000, donations: 0, selfPaidKvPv: 0 } as const
    const crossBorder = { year: 2025, wageEur: 80_000, withholdingTaxEur: 3_600, retirementProvisionEur: 9_000, otherProvisionEur: 1_500, healthInsuranceEur: 4_000, commuterAllowance: 0, donations: 0 } as const
    const provision: PersonProvision = { pensionOwnEur: 0, pensionEmployerEur: 0, healthBasicEur: 5_000, healthWithSickPayEur: 0, careEur: 800, employerSubsidyEur: 0, otherEur: 0, reducedOtherCap: false }
    const selfEmployed = { year: 2025, business: { selfEmployedEur: 50_000, tradeEur: 0 }, provision, donations: 0 } as const

    for (const [without, withRent] of [
      [taxEstimatePensioner(pensioner), taxEstimatePensioner({ ...pensioner, rentalSurplusEur: 6_000 })],
      [taxEstimateCrossBorder(crossBorder), taxEstimateCrossBorder({ ...crossBorder, rentalSurplusEur: 6_000 })],
      [taxEstimateSelfEmployed(selfEmployed), taxEstimateSelfEmployed({ ...selfEmployed, rentalSurplusEur: 6_000 })],
    ] as const) {
      expect(range(withRent).taxableIncome.to).toBe(range(without).taxableIncome.to + 6_000)
      expect(range(withRent).breakdown?.rentalSurplusEur).toBe(6_000)
    }
  })
})

describe('single estimate: capital income taxed with the return (§ 32d Abs. 1 EStG)', () => {
  const plain = range(taxEstimateEmployee(employee))
  const none = { membership: { kind: 'none' }, state: 'BY', postalCode: null, withheld: 0, children: 0 } as const

  it('the record becomes the income above the Sparer-Pauschbetrag of one person (§ 20 Abs. 9 Satz 1 EStG)', () => {
    const record = { incomeEur: 5_000, capitalGainsTaxWithheldEur: 1_000, soliWithheldEur: 55, churchTaxWithheldEur: 80 }
    expect(singleFlatRateCapital(2025, record)).toEqual({ incomeEur: 4_000, withheldEur: 1_055, churchTaxWithheldEur: 80 })
    expect(singleFlatRateCapital(2022, record).incomeEur).toBe(5_000 - 801)
    expect(singleFlatRateCapital(2025, { ...record, incomeEur: 600 }).incomeEur).toBe(0)
    expect(singleFlatRateCapital(2025, null)).toEqual({ incomeEur: 0, withheldEur: 0, churchTaxWithheldEur: 0 })
  })

  it('charges 25 % and 5,5 % Soli on income no bank taxed (a foreign depot)', () => {
    const foreign = range(taxEstimateEmployee({ ...employee, capital: { incomeEur: 4_000, withheldEur: 0, churchTaxWithheldEur: 0 } }))

    expect(foreign.incomeTax).toEqual({ from: plain.incomeTax.from + 1_000, to: plain.incomeTax.to + 1_000 })
    // § 3 Abs. 3 Satz 2 SolZG: no exemption limit on the flat tax, and it does not lift the tariff tax over the limit.
    expect(foreign.solidaritaetszuschlag).toEqual({ from: plain.solidaritaetszuschlag.from + 55, to: plain.solidaritaetszuschlag.to + 55 })
    expect(foreign.result).toEqual({ from: plain.result.from - 1_055, to: plain.result.to - 1_055 })
    expect(foreign.taxableIncome).toEqual(plain.taxableIncome)
    expect(foreign.breakdown?.capitalFlatTaxEur).toBe(1_000)
    // The breakdown names the tariff tax and the § 35a reduction without the flat tax.
    expect(foreign.breakdown?.tariffTax).toEqual(plain.breakdown?.tariffTax)
    expect(foreign.breakdown?.householdReductionEur).toBe(plain.breakdown?.householdReductionEur)
  })

  it('is neutral when the bank withheld exactly what is due', () => {
    const taxed = range(taxEstimateEmployee({ ...employee, capital: { incomeEur: 4_000, withheldEur: 1_055, churchTaxWithheldEur: 0 } }))

    expect(taxed.result).toEqual(plain.result)
    expect(taxed.anrechnung).toBe(plain.anrechnung + 1_055)
  })

  it('refunds what a bank withheld on income inside the Sparer-Pauschbetrag (no Freistellungsauftrag)', () => {
    const capital = singleFlatRateCapital(2025, { incomeEur: 1_000, capitalGainsTaxWithheldEur: 250, soliWithheldEur: 13.75, churchTaxWithheldEur: 0 })
    const refunded = range(taxEstimateEmployee({ ...employee, capital }))

    expect(refunded.incomeTax).toEqual(plain.incomeTax)
    expect(refunded.result).toEqual({ from: plain.result.from + 263.75, to: plain.result.to + 263.75 })
  })

  it('lowers the flat rate for a church member and charges the church tax on it (§ 32d Abs. 1 Satz 3–5 EStG)', () => {
    const member = { ...none, membership: { kind: 'member', church: 'RK' } } as const
    const without = range(taxEstimateEmployee({ ...employee, churchTax: member }))
    const withCapital = range(taxEstimateEmployee({ ...employee, churchTax: member, capital: { incomeEur: 4_000, withheldEur: 0, churchTaxWithheldEur: 60 } }))

    // Bayern, 8 %: 4.000 / 4,08 = 980 € income tax, 8 % of it = 78 € church tax.
    expect(withCapital.incomeTax.to).toBe(without.incomeTax.to + 980)
    if (without.churchTax?.kind !== 'spanne' || withCapital.churchTax?.kind !== 'spanne') throw new Error('expected a church tax range')
    expect(withCapital.churchTax.due).toEqual({ from: without.churchTax.due.from + 78, to: without.churchTax.due.to + 78 })
    expect(withCapital.churchTax.withheld).toBe(without.churchTax.withheld + 60)
    // 980 € tax, 53,90 € Soli and 78 − 60 € church tax more to pay.
    expect(withCapital.result.to).toBeCloseTo(without.result.to - 980 - 53.9 - 18, 2)
  })

  it('keeps the plain 25 % while the membership is unknown', () => {
    const unknown = { ...none, membership: { kind: 'unknown' } } as const
    const withCapital = range(taxEstimateEmployee({ ...employee, churchTax: unknown, capital: { incomeEur: 4_000, withheldEur: 0, churchTaxWithheldEur: 0 } }))
    const without = range(taxEstimateEmployee({ ...employee, churchTax: unknown }))

    expect(withCapital.incomeTax.to).toBe(without.incomeTax.to + 1_000)
  })

  it('leaves the estimate as it was without capital above the allowance', () => {
    expect(range(taxEstimateEmployee({ ...employee, capital: { incomeEur: 0, withheldEur: 0, churchTaxWithheldEur: 0 } }))).toEqual(plain)
  })
})
