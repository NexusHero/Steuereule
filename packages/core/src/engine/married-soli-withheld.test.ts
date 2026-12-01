import { describe, expect, it } from 'vitest'
import { estimateMarriedCouple, type MarriedEstimateInput } from './married-estimate'

// § 36 Abs. 2 Nr. 2 EStG credits the Soli withheld with the wage tax (LStB Zeile 5). The caller now says
// whether it gives that line or wants it derived; before, an absent line was derived silently.
describe('the withheld Soli of a spouse is an explicit input', () => {
  const employee = { kind: 'employee', grossWage: 120_000, wageTax: 30_000, socialSecurity: 20_000, commuteAllowance: 0, selfPaidHealthCare: 0 } as const
  const base = { year: 2025, b: null, children: 0, childBenefit: 0, rentalSurplus: 0, donations: 0 } satisfies Omit<MarriedEstimateInput, 'a'>

  it('a recorded Zeile 5 is credited as it is', () => {
    const r = estimateMarriedCouple({ ...base, a: { ...employee, soliWithheldEur: 250.5 } })
    // 30.000 wage tax + 250,50 Soli
    expect(r.kind === 'spanne' && r.anrechnung).toBe(30_250.5)
  })

  it('derived, it is the Soli on the wage tax under the single exemption limit of the year', () => {
    const r = estimateMarriedCouple({ ...base, a: { ...employee, soliWithheldEur: 'derive-from-wage-tax' } })
    // 2025: limit 19.950 €; min(5,5 % × 30.000 = 1.650, 11,9 % × 10.050 = 1.195,95) = 1.195,95 (§ 4 SolZG)
    expect(r.kind === 'spanne' && r.anrechnung).toBe(31_195.95)
  })

  it('the breakdown names where the credited Soli comes from', () => {
    const recorded = estimateMarriedCouple({ ...base, a: { ...employee, soliWithheldEur: 250.5 } })
    const derived = estimateMarriedCouple({ ...base, a: { ...employee, soliWithheldEur: 'derive-from-wage-tax' } })
    expect(recorded.kind === 'spanne' && recorded.breakdown?.persons?.[0]?.soliWithheld).toEqual({ eur: 250.5, source: 'certificate' })
    // the same 1.195,95 € as above
    expect(derived.kind === 'spanne' && derived.breakdown?.persons?.[0]?.soliWithheld).toEqual({ eur: 1195.95, source: 'derived-from-wage-tax' })
  })

  it('a year without a tariff gives no estimate instead of a Soli of 0', () => {
    expect(estimateMarriedCouple({ ...base, year: 2021, a: { ...employee, soliWithheldEur: 'derive-from-wage-tax' } })).toEqual({ kind: 'nicht-moeglich', reason: 'jahr-ohne-tarif' })
  })
})
