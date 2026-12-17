import { asCents } from '../common/cents'
import { checkRentalRepairsCents } from './rental-repairs'
import { describe, expect, it } from 'vitest'
import { checkRentalRepairs, deserializeRentalRepairs, immediatelyDeductibleRepairsEur, serializeRentalRepairs } from './rental-repairs'

describe('repairs after buying a rented building (§ 6 Abs. 1 Nr. 1a EStG)', () => {
  it('counts net repairs in the three years after the purchase against 15 % of the building', () => {
    const result = checkRentalRepairs({ acquiredOn: '2024-04-01', buildingCostEur: 200_000, repairs: [{ doneOn: '2024-06-01', netEur: 18_000 }, { doneOn: '2027-04-02', netEur: 50_000 }, { doneOn: '2027-04-01', netEur: 1_000 }] })
    expect(result).toEqual({ windowEnd: '2027-04-01', limitEur: 30_000, withinWindowEur: 19_000, exceeds: false, roomLeftEur: 11_000 })
  })

  it('says when the limit is crossed', () => {
    expect(checkRentalRepairs({ acquiredOn: '2024-04-01', buildingCostEur: 200_000, repairs: [{ doneOn: '2025-01-10', netEur: 30_001 }] })).toMatchObject({ exceeds: true, roomLeftEur: 0 })
    expect(checkRentalRepairs({ acquiredOn: '2024-04-01', buildingCostEur: 200_000, repairs: [{ doneOn: '2025-01-10', netEur: 30_000 }] })).toMatchObject({ exceeds: false, roomLeftEur: 0 })
  })

  it('refuses what it cannot read', () => {
    expect(() => checkRentalRepairs({ acquiredOn: '01.04.2024', buildingCostEur: 1, repairs: [] })).toThrow(RangeError)
    expect(() => checkRentalRepairs({ acquiredOn: '2024-04-01', buildingCostEur: 0, repairs: [] })).toThrow(RangeError)
  })
})

describe('stored repairs (ADR-0099 §8)', () => {
  it('round-trips the list and reads an empty one as none', () => {
    const stored = serializeRentalRepairs([{ betrag: 4300, datum: '2024-05-02' }, { betrag: 800, datum: null }])
    expect(deserializeRentalRepairs(stored)).toEqual([{ betrag: 4300, datum: '2024-05-02' }, { betrag: 800, datum: null }])
    expect(serializeRentalRepairs([])).toBeNull()
    expect(deserializeRentalRepairs(null)).toEqual([])
  })

  it('drops what is not a whole amount and reads a broken column as none', () => {
    expect(deserializeRentalRepairs('[{"betrag":-1},{"betrag":12.5},{"betrag":100,"datum":"x"}]')).toEqual([{ betrag: 100, datum: null }])
    expect(deserializeRentalRepairs('{')).toEqual([])
  })
})

describe('the repairs deducted in the year (Anlage V Kz 36)', () => {
  it('deducts every invoice of the year when no purchase window applies', () => {
    expect(immediatelyDeductibleRepairsEur({ repairs: [{ betrag: 1200, datum: '2025-03-01' }, { betrag: 800, datum: null }], acquiredOn: null, buildingCostEur: 0, taxYear: 2025 })).toBe(2000)
  })

  it('deducts them within three years of the purchase while they stay under 15 % of the building', () => {
    expect(immediatelyDeductibleRepairsEur({ repairs: [{ betrag: 10_000, datum: '2025-03-01' }], acquiredOn: '2024-01-15', buildingCostEur: 200_000, taxYear: 2025 })).toBe(10_000)
  })

  it('leaves out what goes into the depreciation once the 15 % are crossed, dated or not', () => {
    const repairs = [
      { betrag: 25_000, datum: '2025-03-01' },
      { betrag: 6_000, datum: null },
    ]
    expect(immediatelyDeductibleRepairsEur({ repairs, acquiredOn: '2024-01-15', buildingCostEur: 200_000, taxYear: 2025 })).toBe(0)
  })

  it('deducts an invoice after the window even when the window crossed the limit', () => {
    const repairs = [
      { betrag: 40_000, datum: '2025-03-01' },
      { betrag: 3_000, datum: '2027-02-01' },
    ]
    expect(immediatelyDeductibleRepairsEur({ repairs, acquiredOn: '2024-01-15', buildingCostEur: 200_000, taxYear: 2025 })).toBe(3_000)
  })

  it('deducts an undated invoice of a building bought more than three years before', () => {
    expect(immediatelyDeductibleRepairsEur({ repairs: [{ betrag: 50_000, datum: null }], acquiredOn: '2019-06-01', buildingCostEur: 200_000, taxYear: 2025 })).toBe(50_000)
  })
})

it('compares cents at the exact 15 percent boundary, including the last cent of room', () => {
  const check = (net: number) => checkRentalRepairsCents({
    acquiredOn: '2024-01-01', buildingCostEur: asCents(100_010),
    repairs: [{ doneOn: '2025-03-01', netEur: asCents(net) }],
  })
  expect(check(15000)).toMatchObject({ limitEur: 15001, roomLeftEur: 1, exceeds: false })
  expect(check(15001)).toMatchObject({ roomLeftEur: 0, exceeds: false })
  expect(check(15002)).toMatchObject({ roomLeftEur: 0, exceeds: true })
})
