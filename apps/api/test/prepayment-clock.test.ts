// Unit tier (ADR-0004): the day the prepayment proposal counts from (#652, ADR-0119). Today in Berlin,
// unless the e2e stack fixes a day with PREPAYMENT_TODAY; production refuses that.
import { describe, expect, it } from 'vitest'
import { todayIso } from '@steuereule/core'
import { prepaymentClockFrom } from '../src/prepayment/prepayment-clock.js'

describe('prepaymentClockFrom', () => {
  it('is today without the variable', () => {
    expect(prepaymentClockFrom({})()).toBe(todayIso())
    expect(prepaymentClockFrom({ PREPAYMENT_TODAY: '  ' })()).toBe(todayIso())
  })

  it('is the fixed day outside production', () => {
    expect(prepaymentClockFrom({ PREPAYMENT_TODAY: '2026-04-01', NODE_ENV: 'test' })()).toBe('2026-04-01')
  })

  it('refuses a day that is not an ISO date', () => {
    expect(() => prepaymentClockFrom({ PREPAYMENT_TODAY: '01.04.2026' })).toThrow(/PREPAYMENT_TODAY/)
  })

  it('refuses to start in production with a fixed day', () => {
    expect(() => prepaymentClockFrom({ PREPAYMENT_TODAY: '2026-04-01', NODE_ENV: 'production' })).toThrow(/production/)
  })
})
