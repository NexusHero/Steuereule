import { describe, expect, it } from 'vitest'
import { asCents, RENTAL_UNCLEAR, type Cents } from '@steuereule/core'
import type { CommuteInputs } from '../src/commute/commute.repository.js'
import { storedWholeEuroCents } from '../src/tax-estimate/stored-amounts.js'
import { commuterAllowanceFrom } from '../src/tax-estimate/tax-estimate.service.js'

describe('storedWholeEuroCents for rental fields reported in whole euros', () => {
  const field = 'vermietung.mieteinnahmen'

  it('keeps cents unchanged without scaling a second time', () => {
    for (const value of [0, 100, 108_000, 123_456_700]) expect(storedWholeEuroCents(asCents(value), field)).toBe(value)
  })

  it('counts missing or unclear fields as zero', () => {
    for (const value of [null, undefined, RENTAL_UNCLEAR] as const) expect(storedWholeEuroCents(value, field)).toBe(0)
  })

  it('rejects invalid stored values without disclosing them', () => {
    for (const value of [108_050, 0.1, -100, Number.NaN, Infinity, 10 ** 18, '1080.50', '1080,50', '108000', '', ' 12', 'abc', 'spaeter']) {
      const read = () => storedWholeEuroCents(value as Cents, field)
      expect(read).toThrow('The stored value of "vermietung.mieteinnahmen" is not a whole-euro amount.')
    }
    expect(() => storedWholeEuroCents(asCents(108_050), field)).not.toThrow(/108050/)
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
