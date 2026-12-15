import { describe, expect, it } from 'vitest'
import {
  completedMonthsOf,
  nextPrepaymentDueDate,
  projectToYearEnd,
  prepaymentAdjustment,
  prepaymentDueDates,
  prepaymentMinimums,
  type PrepaymentNotice,
} from './prepayment-adjustment'

const NOTICE: PrepaymentNotice = { year: 2026, noticeDate: '2025-11-14', amountsEur: [2500, 2500, 2500, 2500] }

describe('the due dates of § 37 Abs. 1 EStG', () => {
  it('are the 10th of March, June, September and December', () => {
    expect(prepaymentDueDates(2026)).toEqual(['2026-03-10', '2026-06-10', '2026-09-10', '2026-12-10'])
  })

  it('the next one is the coming due date; on the day itself the payment is already due', () => {
    expect(nextPrepaymentDueDate('2026-01-05')).toBe('2026-03-10')
    expect(nextPrepaymentDueDate('2026-03-10')).toBe('2026-06-10')
    expect(nextPrepaymentDueDate('2026-12-11')).toBe('2027-03-10')
  })
})

describe('whether the app proposes to adjust the prepayments (§ 37 Abs. 3 EStG)', () => {
  it('proposes nothing while the range of the estimate covers the prepayments', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 8000, to: 12000 }, today: '2026-04-01' })
    expect(result).toMatchObject({ kind: 'none', reason: 'range-covers', fixedEur: 10000 })
  })

  it('proposes nothing when the whole range is off by less than 400 €', () => {
    expect(prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 9620, to: 9700 }, today: '2026-04-01' })).toMatchObject({ kind: 'none', reason: 'below-threshold' })
    expect(prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 10300, to: 10399 }, today: '2026-04-01' })).toMatchObject({ kind: 'none', reason: 'below-threshold' })
  })

  it('takes 400 € as enough, at either end of the range', () => {
    expect(prepaymentMinimums(2026)).toEqual({ perYearEur: 400, perDateEur: 100 })
    expect(prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 9000, to: 9600 }, today: '2026-04-01' }).kind).toBe('reduce')
    expect(prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 10400, to: 11000 }, today: '2026-04-01' }).kind).toBe('increase')
  })

  it('a halved profit: lowers the open due dates so that even the upper end of the range is paid', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 4200, to: 5100.4 }, today: '2026-04-01' })
    expect(result).toMatchObject({ kind: 'reduce', fixedEur: 10000, targetEur: 5101, differenceEur: -4899 })
    if (result.kind === 'none') throw new Error('expected a proposal')
    // 10.3. is paid (2 500 €); the remaining 2 601 € go onto the three open dates.
    expect(result.dates).toEqual([
      { date: '2026-03-10', fixedEur: 2500, proposedEur: 2500, open: false },
      { date: '2026-06-10', fixedEur: 2500, proposedEur: 867, open: true },
      { date: '2026-09-10', fixedEur: 2500, proposedEur: 867, open: true },
      { date: '2026-12-10', fixedEur: 2500, proposedEur: 867, open: true },
    ])
    expect(result.dates.reduce((sum, d) => sum + d.proposedEur, 0)).toBe(result.targetEur)
  })

  it('more profit: raises the open dates to the lower end of the range, not more', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 13000.6, to: 15000 }, today: '2026-07-20' })
    expect(result).toMatchObject({ kind: 'increase', targetEur: 13000, differenceEur: 3000 })
    if (result.kind === 'none') throw new Error('expected a proposal')
    expect(result.dates.map((d) => d.proposedEur)).toEqual([2500, 2500, 4000, 4000])
  })

  it('an increase is at least 100 € per open date (§ 37 Abs. 5 Satz 2 EStG)', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 10400, to: 10400 }, today: '2026-01-02' })
    if (result.kind === 'none') throw new Error('expected a proposal')
    for (const date of result.dates) expect(date.proposedEur - date.fixedEur).toBeGreaterThanOrEqual(100)
  })

  it('when the paid dates already cover the tax, the open ones go to 0 €', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 3000, to: 4000 }, today: '2026-09-15' })
    if (result.kind === 'none') throw new Error('expected a proposal')
    expect(result.targetEur).toBe(4000)
    expect(result.dates.map((d) => d.proposedEur)).toEqual([2500, 2500, 2500, 0])
  })

  it('below 400 € a year no prepayments are set at all (§ 37 Abs. 5 Satz 1 EStG)', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 0, to: 350 }, today: '2026-02-01' })
    expect(result).toMatchObject({ kind: 'reduce', targetEur: 0, belowMinimum: true })
    if (result.kind === 'none') throw new Error('expected a proposal')
    expect(result.dates.every((d) => d.proposedEur === 0)).toBe(true)
  })

  it('a refund in the estimate counts as no tax to prepay', () => {
    const result = prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: -800, to: -200 }, today: '2026-02-01' })
    expect(result).toMatchObject({ kind: 'reduce', targetEur: 0, expectedTax: { from: 0, to: 0 } })
  })

  it('after the last due date of the year there is nothing left to adjust', () => {
    expect(prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 2000, to: 3000 }, today: '2026-12-10' })).toMatchObject({ kind: 'none', reason: 'no-date-left' })
  })

  it('a notice for the coming year leaves every date open', () => {
    const result = prepaymentAdjustment({ notice: { ...NOTICE, year: 2027 }, expectedTax: { from: 2000, to: 3000 }, today: '2026-12-02' })
    if (result.kind === 'none') throw new Error('expected a proposal')
    expect(result.dates.every((d) => d.open)).toBe(true)
    expect(result.dates.map((d) => d.proposedEur)).toEqual([750, 750, 750, 750])
  })

  it('rejects amounts that are not whole non-negative euros', () => {
    expect(() => prepaymentAdjustment({ notice: { ...NOTICE, amountsEur: [2500, -1, 2500, 2500] }, expectedTax: { from: 0, to: 1 }, today: '2026-02-01' })).toThrow()
    expect(() => prepaymentAdjustment({ notice: NOTICE, expectedTax: { from: 5, to: 1 }, today: '2026-02-01' })).toThrow()
  })
})

describe('the profit booked so far, projected to the year end (ADR-0119)', () => {
  it('counts the months of the year that are over before today', () => {
    expect(completedMonthsOf(2026, '2026-01-31')).toBe(0)
    expect(completedMonthsOf(2026, '2026-04-01')).toBe(3)
    expect(completedMonthsOf(2026, '2026-12-02')).toBe(11)
    expect(completedMonthsOf(2026, '2027-02-01')).toBe(12)
    expect(completedMonthsOf(2027, '2026-12-02')).toBe(0)
  })

  it('scales the amount to twelve months, in cents', () => {
    expect(projectToYearEnd(0.29, 8)).toBe(0.44)
    expect(projectToYearEnd(-0.29, 8)).toBe(-0.44)
    expect(projectToYearEnd(9000, 3)).toBe(36000)
    expect(projectToYearEnd(1000, 11)).toBe(1090.91)
    expect(projectToYearEnd(1000, 12)).toBe(1000)
    expect(() => projectToYearEnd(1000, 0)).toThrow()
  })
})
