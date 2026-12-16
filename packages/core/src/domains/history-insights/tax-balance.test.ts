import { asCents } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import type { HistoryValue } from '../year-history'
import { taxBalance } from './tax-balance'

const exact = (value: number): HistoryValue => ({ tier: 'bescheid', value, source: 'bescheid' })
const range = (from: number, to: number): HistoryValue => ({ tier: 'schaetzung', range: { from, to }, source: 'schaetzung' })
const open: HistoryValue = { tier: 'offen', missing: ['x'] }

describe('taxBalance', () => {
  it('sums the income tax of the Bescheide exactly and of the estimates as a range, apart', () => {
    const balance = taxBalance(
      [
        { year: 2022, incomeTax: exact(5_000), refund: exact(700) },
        { year: 2023, incomeTax: exact(6_000), refund: exact(-300) },
        { year: 2024, incomeTax: range(6_500, 7_000), refund: range(100, 400) },
        { year: 2025, incomeTax: open, refund: open },
      ],
      [],
    )
    expect(balance.incomeTaxAssessed).toEqual({ sum: 11_000, years: [2022, 2023] })
    expect(balance.incomeTaxEstimated).toEqual({ range: { from: 6_500, to: 7_000 }, years: [2024] })
    expect(balance.refundsReceived).toEqual({ sum: 700, years: [2022] })
    expect(balance.backPayments).toEqual({ sum: 300, years: [2023] })
    expect(balance.yearsWithoutFigures).toEqual([2025])
  })
  it('has no estimate sum when no year is an estimate', () => {
    expect(taxBalance([{ year: 2022, incomeTax: exact(1), refund: exact(1) }], []).incomeTaxEstimated).toBeNull()
  })
  it('sums the owl effects as a range since the day of the first one, as an estimate at the time of the confirmation', () => {
    const balance = taxBalance([], [
      { year: 2024, fieldKey: 'pendler.km', effectFromCent: asCents(10000), effectToCent: asCents(14000), day: '2026-03-02' },
      { year: 2024, fieldKey: 'arbeitsmittel.x', effectFromCent: asCents(4500), effectToCent: asCents(4500), day: '2026-02-11' },
      { year: 2025, fieldKey: 'spenden.y', effectFromCent: asCents(-501), effectToCent: asCents(1000), day: '2026-04-01' },
    ])
    expect(balance.owl).toEqual({ since: '2026-02-11', sum: { from: 13_999, to: 19_500 }, count: 3 })
  })
  it('shows no owl value before the first confirmation', () => {
    expect(taxBalance([], []).owl).toBeNull()
  })
})
