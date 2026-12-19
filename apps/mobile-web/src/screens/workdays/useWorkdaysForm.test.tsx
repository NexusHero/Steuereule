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
  it('recomputes a restored BW suggestion for a shorter period and keeps a different correction', () => {
    for (const [saved, expected] of [[11, '3'], [8, '8']] as const) {
      const result = form({ ...unknown, workdays: [1, 2, 3, 4, 5], publicHolidays: saved, publicHolidayRegion: 'BW' }, null)
      act(() => result.current.fields.setFirstFrom('01.07.2025'))
      expect(result.current.fields.publicHolidays).toBe(expected)
    }
  })

  it('shows the parallel month before saving and requires actual journeys on each route', () => {
    const result = form({ ...unknown, workdays: [1, 2, 3, 4, 5], periodTo: '30.06.2025', secondFrom: '01.06.2025',
      secondOneWayKm: 20, secondTransport: 'pkw' }, null)
    expect(result.current.derived.parallelMonths).toEqual([{ month: 6, days: 30 }])
    expect(result.current.derived.datesValid).toBe(false)
    act(() => { result.current.fields.setTravelDays('80'); result.current.fields.setSecondTravelDays('110') })
    expect(result.current.derived.datesValid).toBe(true)
    expect(result.current.derived.travelInvalid).toBe(false)
  })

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
