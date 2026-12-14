import { expect, it } from 'vitest'
import { CAPITAL_FIELDS, EMPTY_CAPITAL, mandatoryCapitalFields, setCapitalField } from '../domains/capital'
import { depreciationRatePercent, emptyRentalObject, RENTAL_FIELDS, setRentalField } from '../domains/rental'
import { incomePortionPercent, taxableSharePercent } from '../domains/pension'
import { calculateDifferentialChildBenefit } from '../domains/children'
import { estimateMarriedCouple } from './married-estimate'

it('keeps unanswered investment fields distinct from amounts explicitly entered as zero', () => {
  const capital = setCapitalField(EMPTY_CAPITAL, 'kapitalertraege', { kind: 'erfasst', value: 0 })
  expect(mandatoryCapitalFields('auslaendischer-broker')).toEqual(['kapitalertraege', 'sparerPauschbetrag'])
  expect(capital.kapitalertraege).toEqual({ kind: 'erfasst', value: 0 })
  for (const field of CAPITAL_FIELDS) expect(EMPTY_CAPITAL[field]).toEqual({ kind: 'offen' })
})

it('preserves all four rental inputs and identifies a rejected field before assessment', () => {
  const property = emptyRentalObject('one')
  expect(RENTAL_FIELDS).toEqual(['mieteinnahmen', 'anschaffungskosten', 'baujahr', 'werbungskosten'])
  for (const field of RENTAL_FIELDS) {
    expect(setRentalField(property, field, { kind: 'unklar' })[field]).toEqual({ kind: 'unklar' })
    expect(() => setRentalField(property, field, { kind: 'erfasst', value: -1 })).toThrow(field)
  }
  expect(() => setCapitalField(EMPTY_CAPITAL, 'kirchensteuer', { kind: 'erfasst', value: 1.5 })).toThrow('kirchensteuer')
})

it.each([-1, 2021.5, Infinity, NaN])('rejects invalid years and ages (%s) before looking up a rate', value => {
  expect(taxableSharePercent(value)).toBeNull()
  expect(depreciationRatePercent(value)).toBeNull()
  expect(incomePortionPercent(value)).toBeNull()
})

it('rejects non-finite child allowance amounts without treating them as zero', () => {
  for (const amount of [NaN, Infinity, -1]) {
    expect(() => calculateDifferentialChildBenefit('2018-05-01', 2025, amount)).toThrow('swissAllowanceEur')
  }
})

it('reports the sum of individual claims even when the general benefit input is different', () => {
  const employee = { kind: 'employee', grossWage: 10000, wageTax: 0, socialSecurity: 0,
    commuteAllowance: 0, selfPaidHealthCare: 0, soliWithheldEur: 'derive-from-wage-tax' } as const
  const estimate = estimateMarriedCouple({
    year: 2025, a: employee, b: employee, children: 2, childBenefit: 0, rentalSurplus: 0, donations: 0,
    childAllowances: [{ allowanceEur: 1000, childBenefitEur: 300 }, { allowanceEur: 2000, childBenefitEur: 510 }],
  })
  expect(estimate).toMatchObject({ kind: 'spanne', breakdown: { childAllowance: { used: false, childBenefitEur: 810 } } })
})
