import { describe, expect, it } from 'vitest'
import { taxEstimateCrossBorder, taxEstimateEmployee, taxEstimateSelfEmployed, type TaxEstimate } from './tax-estimate'
import type { PersonProvision } from '../domains/provision'

// § 36 Abs. 2 Nr. 2 EStG credits the Soli the employer withheld with the wage tax, as the
// Lohnsteuerbescheinigung certifies it (Zeile 5). The caller says whether it gives that line or wants it
// derived from the wage tax; the result says which of the two the estimate used.
//
// The derived amount for 30.000 € wage tax in 2025 (§ 4 SolZG, Freigrenze 19.950 € for a single person):
// min(5,5 % × 30.000 = 1.650, 11,9 % × (30.000 − 19.950) = 1.195,95) = 1.195,95 €.
const DERIVED_2025_ON_30000 = 1195.95

const soliOf = (estimate: TaxEstimate) => (estimate.kind === 'spanne' ? estimate.breakdown?.persons?.[0]?.soliWithheld : 'no estimate')
const resultOf = (estimate: TaxEstimate) => (estimate.kind === 'spanne' ? estimate.result : null)

describe('employee: the withheld Soli is an explicit input', () => {
  const employee = {
    year: 2025,
    bruttoarbeitslohn: 120_000,
    lohnsteuer: 30_000,
    sozialversicherung: 20_000,
    commuterAllowance: 0,
    otherIncomeRelatedExpenses: 0,
    donations: 0,
    selfPaidKvPv: 0,
  } as const

  it('a recorded Zeile 5 is credited as it is and named as the certificate', () => {
    const recorded = taxEstimateEmployee({ ...employee, soliWithheldEur: 250.5 })
    const derived = taxEstimateEmployee({ ...employee, soliWithheldEur: 'derive-from-wage-tax' })
    expect(soliOf(recorded)).toEqual({ eur: 250.5, source: 'certificate' })
    expect(soliOf(derived)).toEqual({ eur: DERIVED_2025_ON_30000, source: 'derived-from-wage-tax' })
    // Only the credit differs: 250,50 − 1.195,95 = −945,45 € less refund at both ends.
    expect(resultOf(recorded)!.from - resultOf(derived)!.from).toBeCloseTo(-945.45, 2)
    expect(resultOf(recorded)!.to - resultOf(derived)!.to).toBeCloseTo(-945.45, 2)
  })

  it('a recorded 0 € is credited as 0 €, not derived', () => {
    const zero = taxEstimateEmployee({ ...employee, soliWithheldEur: 0 })
    expect(soliOf(zero)).toEqual({ eur: 0, source: 'certificate' })
  })
})

describe('cross-border commuter with a German wage of the same year', () => {
  const crossBorder = {
    year: 2025,
    wageEur: 60_000,
    withholdingTaxEur: 2_700,
    retirementProvisionEur: 0,
    otherProvisionEur: 0,
    healthInsuranceEur: 0,
    commuterAllowance: 0,
    donations: 0,
  } as const
  const german = { gross: 80_000, wageTax: 30_000, socialSecurity: 0 } as const

  it('the German certificate’s Zeile 5 is credited as it is', () => {
    const recorded = taxEstimateCrossBorder({ ...crossBorder, germanWage: { ...german, soliWithheldEur: 100 } })
    const derived = taxEstimateCrossBorder({ ...crossBorder, germanWage: { ...german, soliWithheldEur: 'derive-from-wage-tax' } })
    expect(soliOf(recorded)).toEqual({ eur: 100, source: 'certificate' })
    expect(soliOf(derived)).toEqual({ eur: DERIVED_2025_ON_30000, source: 'derived-from-wage-tax' })
    // 100 − 1.195,95 = −1.095,95 €
    expect(resultOf(recorded)!.from - resultOf(derived)!.from).toBeCloseTo(-1095.95, 2)
  })

  it('without a German wage nothing Soli was withheld in Germany and nothing is reported', () => {
    expect(soliOf(taxEstimateCrossBorder(crossBorder))).toBeUndefined()
  })
})

describe('self-employed with a job beside the business', () => {
  const provision: PersonProvision = { pensionOwnEur: 0, pensionEmployerEur: 0, healthBasicEur: 0, healthWithSickPayEur: 0, careEur: 0, employerSubsidyEur: 0, otherEur: 0, reducedOtherCap: false }
  const base = { year: 2025, business: { selfEmployedEur: 40_000 }, provision, donations: 0 } as const
  const wage = { gross: 100_000, wageTax: 30_000, socialSecurity: 0, workExpensesEur: 0 } as const

  it('the side job’s Zeile 5 is credited as it is', () => {
    const recorded = taxEstimateSelfEmployed({ ...base, wage: { ...wage, soliWithheldEur: 300 } })
    const derived = taxEstimateSelfEmployed({ ...base, wage: { ...wage, soliWithheldEur: 'derive-from-wage-tax' } })
    expect(soliOf(recorded)).toEqual({ eur: 300, source: 'certificate' })
    expect(soliOf(derived)).toEqual({ eur: DERIVED_2025_ON_30000, source: 'derived-from-wage-tax' })
    // 300 − 1.195,95 = −895,95 €
    expect(resultOf(recorded)!.from - resultOf(derived)!.from).toBeCloseTo(-895.95, 2)
  })

  it('without a wage no Soli was withheld and nothing is reported', () => {
    expect(soliOf(taxEstimateSelfEmployed(base))).toBeUndefined()
  })
})
