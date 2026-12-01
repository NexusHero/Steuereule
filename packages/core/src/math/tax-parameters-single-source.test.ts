import { describe, expect, it } from 'vitest'
import {
  CHILD_BEA_ALLOWANCE_STEPS,
  STUDY_DEDUCTION_STEPS,
  getTaxYearParameters,
  valueForYear,
} from './tax-parameters'
import { homeOfficeDeduction } from '../domains/business/profit'
import { calculateHouseholdServicesReduction } from '../domains/household-services'
import { calculateExtraordinaryBurden } from '../domains/extraordinary-burdens'

const YEARS = [2022, 2023, 2024, 2025, 2026] as const

// The amounts that were typed into domains/ and engine/ and now have one source (finding B).
describe('tax parameters as the one source of the amounts', () => {
  it.each(YEARS)('%i: pension lump sum 102 € (§ 9a Satz 1 Nr. 3 EStG)', (year) => {
    expect(getTaxYearParameters(year).lumpSums.pension).toBe(102)
  })

  it.each(YEARS)('%i: BEA 2.928 € for both parents (§ 32 Abs. 6 Satz 1 EStG: 2 × 1.464 €)', (year) => {
    expect(getTaxYearParameters(year).children.beaAllowanceEur).toBe(2928)
  })

  it('the BEA outside the registry years is the same step, not a second literal', () => {
    expect(valueForYear(CHILD_BEA_ALLOWANCE_STEPS, 2021)).toBe(2928)
  })

  it.each(YEARS)('%i: the estimate bands of the provision', (year) => {
    expect(getTaxYearParameters(year).provision.socialSecurityDeductibleShare).toEqual({ from: 0.91, to: 0.93 })
    expect(getTaxYearParameters(year).provision.statutoryPensionerHealthShare).toEqual({ from: 0.11, to: 0.13 })
  })

  it('§ 35a: the registry years read the one step; a year outside it has no figure', () => {
    const expected = { minijobRate: 0.2, minijobMaxEur: 510, servicesRate: 0.2, servicesMaxEur: 4000, craftsmenRate: 0.2, craftsmenMaxEur: 1200 }
    for (const year of YEARS) expect(getTaxYearParameters(year).householdServices).toEqual(expected)
    // 20 % of 30.000 € capped at 4.000 € in a registry year
    expect(calculateHouseholdServicesReduction({ year: 2025, servicesEur: 30_000 }).servicesReductionEur).toBe(4000)
    // the caps of 2019 or 2027 are not verified here: open, not the current amounts
    const outside: number = 2019
    expect(calculateHouseholdServicesReduction({ year: outside, servicesEur: 30_000 })).toEqual({ kind: 'unsupported-year', year: 2019 })
    const later: number = 2027
    expect(calculateHouseholdServicesReduction({ year: later, servicesEur: 30_000 })).toEqual({ kind: 'unsupported-year', year: 2027 })
  })

  it('§ 33 Abs. 3: the registry years read the one step; a year outside it has no figure', () => {
    for (const year of YEARS) expect(getTaxYearParameters(year).reasonableBurden.tier1MaxGdeEur).toBe(15340)
    for (const year of YEARS) expect(getTaxYearParameters(year).reasonableBurden.tier2MaxGdeEur).toBe(51130)
    // single, no children, GdE 30.000: 5 % of 15.340 (767) + 6 % of 14.660 (879,60) = 1.646,60 reasonable burden
    expect(calculateExtraordinaryBurden({ year: 2025, gdeEur: 30_000, expensesEur: 2_000, filing: 'einzel', childrenCount: 0 }).reasonableBurdenEur).toBe(1646.6)
    const outside: number = 2019
    expect(calculateExtraordinaryBurden({ year: outside, gdeEur: 30_000, expensesEur: 2_000, filing: 'einzel', childrenCount: 0 })).toEqual({ kind: 'unsupported-year', year: 2019 })
  })

  it('§ 4 Abs. 5 Satz 1 Nr. 6b EStG: 1.250 € cap until 2022, Jahrespauschale 1.260 € from 2023', () => {
    expect(valueForYear(STUDY_DEDUCTION_STEPS, 2022)).toEqual({ lumpSumEur: null, noOtherWorkplaceCapEur: 1250 })
    expect(valueForYear(STUDY_DEDUCTION_STEPS, 2023)).toEqual({ lumpSumEur: 1260, noOtherWorkplaceCapEur: null })
    expect(homeOfficeDeduction(2022, { kind: 'kein_anderer_arbeitsplatz', costsEur: 2_000 })).toBe(1250)
    // 1.260 € less 1/12 for each of 3 months the conditions are not met: 945 €
    expect(homeOfficeDeduction(2025, { kind: 'mittelpunkt', costsEur: 400, lumpSum: true, monthsMet: 9 })).toBe(945)
    // Until 2022 there is no Jahrespauschale: the costs count
    expect(homeOfficeDeduction(2022, { kind: 'mittelpunkt', costsEur: 400, lumpSum: true })).toBe(400)
    expect(() => homeOfficeDeduction(2023, { kind: 'kein_anderer_arbeitsplatz', costsEur: 2_000 })).toThrow(RangeError)
  })
})
