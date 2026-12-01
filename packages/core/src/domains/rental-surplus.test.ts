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
  const base = { taxYear: 2025, rentEur: 14_400, apportionedCostsEur: 600, workExpensesEur: 3_200, debtInterestEur: 1_000, buildingCostEur: 280_000, completionYear: 1995, acquisitionDate: null }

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

// § 7 Abs. 1 Satz 4 EStG: in the year of acquisition or completion the AfA is reduced by one twelfth for
// each full month before the month of acquisition. § 7 Abs. 4 Satz 1 sets only the rate for buildings
// ("abweichend von Absatz 1 als Absetzung für Abnutzung die folgenden Beträge"), so the twelfths apply to it.
describe('rentalSurplusEur in the year of acquisition (§ 7 Abs. 1 Satz 4 EStG)', () => {
  // 300.000 € building completed 1995: 2 % = 6.000 € a full year, 500 € a month
  const bought = { taxYear: 2025, rentEur: 10_000, apportionedCostsEur: 0, workExpensesEur: 0, debtInterestEur: 0, buildingCostEur: 300_000, completionYear: 1995 }

  it.each([
    // date, AfA, why
    ['2025-03-15', 5_000, 'January and February go before March: 10/12 of 6.000'],
    ['2025-01-01', 6_000, 'no full month before January: 12/12'],
    ['2025-12-31', 500, 'eleven months before December: 1/12'],
    ['2025-07-01', 3_000, 'six months before July: 6/12'],
    ['2024-03-15', 6_000, 'bought the year before: a full year'],
    ['2026-02-01', 0, 'bought after the tax year: no AfA yet'],
  ])('bought on %s: %i € AfA (%s)', (acquisitionDate, depreciationEur) => {
    expect(rentalSurplusEur({ ...bought, acquisitionDate })).toEqual({ kind: 'known', surplusEur: 10_000 - depreciationEur, depreciationEur })
  })

  it('rounds the twelfths to whole euros', () => {
    // 3 % of 123.457 € (completed 2023) = 3.703,71 € a year; bought 1.11.2025: 2/12 = 617,285 → 617 €
    expect(rentalSurplusEur({ ...bought, buildingCostEur: 123_457, completionYear: 2023, acquisitionDate: '2025-11-01' })).toEqual({ kind: 'known', surplusEur: 10_000 - 617, depreciationEur: 617 })
  })

  it('a building completed in the tax year without a date: the month, and so the AfA, is unknown', () => {
    expect(rentalSurplusEur({ ...bought, completionYear: 2025, acquisitionDate: null })).toEqual({ kind: 'unknown', missing: 'anschaffungsdatum' })
  })

  it('an older building without a date counts a full year, as before', () => {
    expect(rentalSurplusEur({ ...bought, acquisitionDate: null })).toEqual({ kind: 'known', surplusEur: 4_000, depreciationEur: 6_000 })
  })

  it('a date that is no date gives no figure', () => {
    expect(rentalSurplusEur({ ...bought, acquisitionDate: '2025-13-01' })).toEqual({ kind: 'unknown', missing: 'anschaffungsdatum' })
  })
})
