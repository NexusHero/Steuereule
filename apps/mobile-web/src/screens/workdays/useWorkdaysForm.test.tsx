import { act } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderHookWithQuery } from '../../../test/test-render'
import type { CommuteInputsDto } from '@steuereule/api-client'
import { useWorkdaysForm } from './useWorkdaysForm'

const unknown = {
  vacationDays: 0, vacationDaysKnown: false,
  sickDays: 0, sickDaysKnown: false,
  homeOfficeDays: 0, homeOfficeDaysKnown: false,
  oneWayKm: 31, transport: 'pkw', publicHolidayRegion: 'BY',
} as CommuteInputsDto

function form(saved: CommuteInputsDto | null, prior: CommuteInputsDto | null) {
  return renderHookWithQuery(() => useWorkdaysForm({ taxYear: 2025, saved, prior, addressState: null, onDone: vi.fn() })).result
}

describe('unconfirmed days are not answers of zero', () => {
  it('leaves all three inputs empty on reload and uses actual journeys if known', () => {
    const result = form(unknown, null)
    act(() => result.current.takeOverPriorYear())
    expect(result.current.fields).toMatchObject({ sick: '', homeOffice: '', vacation: '' })
    expect(result.current.derived.open).toBe(true)
    act(() => result.current.fields.setTravelDays('98'))
    expect(result.current.derived.open).toBe(false)
    expect(result.current.derived.firstTravel).toBe(98)
  })
  it('keeps unknowns open on carry-forward and recomputes regional holidays', () => {
    const result = form(null, unknown)
    act(() => result.current.takeOverPriorYear())
    expect(result.current.fields).toMatchObject({ sick: '', homeOffice: '', vacation: '', region: 'BY' })
    expect(result.current.derived.open).toBe(true)
    expect(Number(result.current.fields.publicHolidays)).toBeGreaterThan(0)
  })
  it('does not invent an employer, means of transport or region from an old partial record', () => {
    const result = form(null, { ...unknown, transport: null, publicHolidayRegion: null })
    act(() => result.current.takeOverPriorYear())
    expect(result.current.fields).toMatchObject({ transport: null, workplace: '', region: null })
    expect(result.current.derived.open).toBe(true)
  })
})
