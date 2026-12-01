import { describe, expect, it } from 'vitest'
import { buildingDepreciationEur, rentalSurplusEur } from './rental'

// § 7 Abs. 4 Satz 1 Nr. 2 EStG: 3 % for a residential building completed after 31.12.2022 (Buchst. a,
// JStG 2022), 2 % after 31.12.1924 (Buchst. b), 2,5 % before 1.1.1925 (Buchst. c).
describe('buildingDepreciationEur', () => {
  it.each([
    [280_000, 1924, 7_000],
    [280_000, 1925, 5_600],
    [280_000, 2022, 5_600],
    [280_000, 2023, 8_400],
    [123_457, 1995, 2_469], // 2 % of 123.457 = 2.469,14
    [123_475, 1900, 3_087], // 2,5 % of 123.475 = 3.086,875
  ])('%i € completed %i: %i €', (cost, year, expected) => {
    expect(buildingDepreciationEur(cost, year)).toBe(expected)
  })

  it('gives no figure for a year that is none', () => {
    expect(buildingDepreciationEur(280_000, -1)).toBeNull()
    expect(buildingDepreciationEur(280_000, 1995.5)).toBeNull()
  })
})

// § 21 Abs. 1 Nr. 1 EStG: Einnahmen less Werbungskosten (§ 9 Abs. 1 Satz 3 Nr. 1 interest, Nr. 7 AfA).
describe('rentalSurplusEur', () => {
  const base = { rentEur: 14_400, apportionedCostsEur: 600, workExpensesEur: 3_200, debtInterestEur: 1_000, buildingCostEur: 280_000, completionYear: 1995 }

  it('rent and Umlagen less costs, interest and AfA', () => {
    // 14.400 + 600 − 3.200 − 1.000 − 5.600 = 5.200
    expect(rentalSurplusEur(base)).toEqual({ kind: 'known', surplusEur: 5_200, depreciationEur: 5_600 })
  })

  it('can be a loss', () => {
    // 3.000 − 3.200 − 1.000 − 8.400 = −9.600
    expect(rentalSurplusEur({ ...base, rentEur: 3_000, apportionedCostsEur: 0, completionYear: 2023 })).toEqual({ kind: 'known', surplusEur: -9_600, depreciationEur: 8_400 })
  })

  it('no AfA without building costs, whatever the year', () => {
    // 14.400 + 600 − 3.200 − 1.000 = 10.800
    expect(rentalSurplusEur({ ...base, buildingCostEur: 0, completionYear: null })).toEqual({ kind: 'known', surplusEur: 10_800, depreciationEur: 0 })
  })

  it('building costs without the year of completion: the AfA rate is unknown, so is the surplus', () => {
    expect(rentalSurplusEur({ ...base, completionYear: null })).toEqual({ kind: 'unknown', missing: 'baujahr' })
  })
})
