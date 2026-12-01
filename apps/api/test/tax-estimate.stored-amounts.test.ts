import { describe, expect, it } from 'vitest'
import { AMOUNT_LATER, CAPITAL_UNCLEAR, RENTAL_UNCLEAR } from '@steuereule/core'
import type { CommuteInputs } from '../src/commute/commute.repository.js'
import { storedWholeEuros } from '../src/tax-estimate/stored-amounts.js'
import { commuterAllowanceFrom } from '../src/tax-estimate/tax-estimate.service.js'

describe('storedWholeEuros: the one reader of a stored whole-euro amount', () => {
  it('reads the digits every write path stores', () => {
    expect(storedWholeEuros('0', 'f')).toBe(0)
    expect(storedWholeEuros('1080', 'f')).toBe(1080)
    expect(storedWholeEuros('1234567', 'f')).toBe(1234567)
  })

  it('counts nothing, „unklar“ and „später“ as 0', () => {
    for (const value of [null, undefined, '', CAPITAL_UNCLEAR, RENTAL_UNCLEAR, AMOUNT_LATER]) expect(storedWholeEuros(value, 'f')).toBe(0)
  })

  it('throws on a value no write path stores instead of counting it as 0, naming the field but not the value', () => {
    for (const value of ['1080.50', '1080,50', '-5', ' 12', 'abc']) {
      expect(() => storedWholeEuros(value, 'kapital.kapitalertraege')).toThrow('"kapital.kapitalertraege" is not a whole-euro amount')
    }
    expect(() => storedWholeEuros('1080.50', 'f')).not.toThrow(/1080/)
  })
})

describe('commuterAllowanceFrom', () => {
  const base: CommuteInputs = { workdays: [1, 2, 3, 4, 5], vacationDays: 30, sickDays: 5, homeOfficeDays: 0, oneWayKm: 30, transport: 'pkw', workplace: null }

  it('is 0 without a commute or without a way to work', () => {
    expect(commuterAllowanceFrom(2025, null)).toBe(0)
    expect(commuterAllowanceFrom(2025, { ...base, oneWayKm: null, transport: null })).toBe(0)
  })

  it('prices a stored way', () => {
    expect(commuterAllowanceFrom(2025, base)).toBeGreaterThan(0)
  })

  it('is null (open) when the days contradict each other or the core rejects the inputs', () => {
    expect(commuterAllowanceFrom(2025, { ...base, vacationDays: 400 })).toBeNull()
    expect(commuterAllowanceFrom(2025, { ...base, workdays: [] })).toBeNull()
    expect(commuterAllowanceFrom(2025, { ...base, oneWayKm: -1 })).toBeNull()
  })
})
