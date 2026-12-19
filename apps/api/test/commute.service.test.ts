import { workExpensesAllowance } from '../src/tax-estimate/estimate-work-expenses.js'
import { describe, expect, it } from 'vitest'
import type { CommuteInputs, CommuteRepository } from '../src/commute/commute.repository.js'
import { CommuteService } from '../src/commute/commute.service.js'

function fakeRepository(): CommuteRepository & { saved: Map<string, CommuteInputs> } {
  const saved = new Map<string, CommuteInputs>()
  return {
    saved,
    findForUserAndYear: async (userId, year) => saved.get(`${userId}:${year}`) ?? null,
    save: async (userId, year, inputs) => {
      saved.set(`${userId}:${year}`, inputs)
      return inputs
    },
  }
}

const INPUTS: CommuteInputs = {
  workdays: [1, 2, 3, 4, 5],
  vacationDays: 30,
  sickDays: 5,
  homeOfficeDays: 20,
  oneWayKm: 30,
  transport: 'pkw',
  workplace: '79539 Lörrach, Hauptstraße 1',
}

describe('ArbeitswegService', () => {
  it('reports nothing entered yet for a fresh tax year', async () => {
    const service = new CommuteService(fakeRepository())

    const status = await service.getState('user-1', 2025)

    expect(status).toEqual({ inputs: null, workdays: null, commuterAllowance: null })
  })

  it('stores the facts and derives Pendlertage and the Entfernungspauschale from the core', async () => {
    const service = new CommuteService(fakeRepository())

    const status = await service.save('user-1', 2025, INPUTS)

    expect(status.inputs).toEqual(INPUTS)
    expect(status.workdays).toEqual({ weekdays: 261, workdays: 226, commuteDays: 206 })
    expect(status.commuterAllowance).toBe(201900)
  })

  it('subtracts the confirmed public holidays from the commute days (F4)', async () => {
    const service = new CommuteService(fakeRepository())
    const without = await service.save('user-1', 2025, INPUTS)
    const withValue = await service.save('user-1', 2025, { ...INPUTS, publicHolidays: 11, publicHolidayRegion: 'BW' })

    expect(withValue.workdays!.commuteDays).toBe(without.workdays!.commuteDays - 11)
    expect(withValue.commuterAllowance!).toBeLessThan(without.commuterAllowance!)
  })

  it('adds a second way after a change of job, each for its share of the commute days (ADR-0079)', async () => {
    const service = new CommuteService(fakeRepository())

    const status = await service.save('user-1', 2025, {
      ...INPUTS,
      periodTo: '31.10.2025',
      secondOneWayKm: 80,
      secondTransport: 'pkw',
      secondFrom: '01.11.2025',
    })

    // 206 commute days by weekdays (218 until October, 43 after, of 261): 172 on 30 km, 34 on 80 km. Each way rounds up (ADR-0094).
    expect(status.commuterAllowance).toBe(100 * (Math.ceil(172 * (20 * 0.3 + 10 * 0.38)) + Math.ceil(34 * (20 * 0.3 + 60 * 0.38))))
  })

  it('leaves the Pauschale open until distance and means of travel are known', async () => {
    const service = new CommuteService(fakeRepository())

    const status = await service.save('user-1', 2025, { ...INPUTS, oneWayKm: null })

    expect(status.workdays?.commuteDays).toBe(206)
    expect(status.commuterAllowance).toBeNull()
  })

  it('refuses more days off than working days', async () => {
    const service = new CommuteService(fakeRepository())

    const save = service.save('user-1', 2025, { ...INPUTS, vacationDays: 300 })

    await expect(save).rejects.toMatchObject({ code: 'ARBEITSTAGE_WIDERSPRUCH' })
  })

  it('subtracts the holidays of the state when only the state is known (scenario Lena: 216 days)', async () => {
    const service = new CommuteService(fakeRepository())
    const status = await service.save('user-1', 2025, { ...INPUTS, oneWayKm: 70, vacationDays: 30, sickDays: 4, homeOfficeDays: 0, publicHolidays: null, publicHolidayRegion: 'BW' })
    expect(status.workdays?.commuteDays).toBe(216)
    // 216 × (20 × 0,30 € + 50 × 0,38 €) = 5.400 €, as the acceptance fixture computes by hand.
    expect(status.commuterAllowance).toBe(540000)
  })

  it('refuses an Arbeitsort longer than its form line, with a German message, and stores nothing', async () => {
    const repository = fakeRepository()
    const service = new CommuteService(repository)
    const fullAddress = 'Musterfirma Beispiel Aktiengesellschaft, Beispielstrasse 155, 12345 Beispielstadt'

    await expect(service.save('user-1', 2025, { ...INPUTS, workplace: fullAddress })).rejects.toMatchObject({ code: 'ARBEITSORT_ZU_LANG', message: expect.stringContaining('zu lang') })
    await expect(service.save('user-1', 2025, { ...INPUTS, secondWorkplace: fullAddress })).rejects.toMatchObject({ code: 'ARBEITSORT_ZU_LANG' })
    expect(repository.saved.size).toBe(0)
    await expect(service.save('user-1', 2025, { ...INPUTS, workplace: 'Musterfirma AG, 12345 Beispielstadt' })).resolves.toBeDefined()
  })
})

describe('calendar facts and the requested allowance', () => {
  const attendance = { ...INPUTS, vacationDays: 61, sickDays: 0, homeOfficeDays: 60, claimHomeOffice: false }
  it('allows the commute but no remote allowance for 140 out of 200 workdays', async () => {
    const result = await new CommuteService(fakeRepository()).save('a', 2025, attendance)
    expect(result.workdays).toMatchObject({ commuteDays: 140, workdays: 200 })
    expect(workExpensesAllowance(2025, attendance)).toBe(result.commuterAllowance!)
    expect(workExpensesAllowance(2025, { ...attendance, claimHomeOffice: true })).toBeGreaterThan(result.commuterAllowance!)
  })

  it('keeps an unknown count open until the user expressly states zero journeys', async () => {
    const open = { ...attendance, sickDaysKnown: false }
    const service = new CommuteService(fakeRepository())
    expect(await service.save('a', 2025, open)).toMatchObject({ workdays: null, commuterAllowance: null })
    expect(workExpensesAllowance(2025, open)).toBeNull()
    expect(await service.save('a', 2025, { ...open, travelDays: 0 })).toMatchObject({ workdays: { commuteDays: 0 }, commuterAllowance: 0 })
  })

  it.each([{ travelDays: 141 }, { periodTo: '31.02.2025' }, { periodTo: '31.10.2025', secondFrom: '30.10.2025' }])('refuses inconsistent dates or days %o', async (extra) => {
    await expect(new CommuteService(fakeRepository()).save('a', 2025, { ...attendance, ...extra })).rejects.toMatchObject({ code: 'FAHRTAGE_WIDERSPRUCH' })
  })
})

it.each([
  [null, null], [null, '01.07.2025'], ['30.06.2025', null], ['01.07.2025', '01.07.2025'],
] as const)('rejects overlapping open routes %s and %s without losing historical data', async (periodTo, secondFrom) => {
  const repo = fakeRepository()
  const data = { ...INPUTS, periodTo, secondFrom, secondOneWayKm: 30, secondTransport: 'pkw' as const }
  const service = new CommuteService(repo)
  await expect(service.save('a', 2025, data)).rejects.toMatchObject({ code: 'FAHRTAGE_WIDERSPRUCH' })
  expect(repo.saved.size).toBe(0)
  await repo.save('a', 2025, data)
  expect(await service.getState('a', 2025)).toEqual({ inputs: data, workdays: null, commuterAllowance: null })
  expect(workExpensesAllowance(2025, data)).toBeNull()
})

it('requires explicit journeys and counts each weekday only once during concurrent jobs', async () => {
  const service = new CommuteService(fakeRepository())
  const overlap = { ...INPUTS, periodTo: '30.06.2025', secondFrom: '01.06.2025', secondOneWayKm: 30,
    secondTransport: 'pkw' as const, publicHolidays: 0, vacationDays: 0, sickDays: 0, homeOfficeDays: 0 }
  await expect(service.save('a', 2025, overlap)).rejects.toMatchObject({ code: 'FAHRTAGE_WIDERSPRUCH' })
  const saved = await service.save('a', 2025, { ...overlap, travelDays: 100, secondTravelDays: 143 })
  expect(saved.workdays).toMatchObject({ weekdays: 261, commuteDays: 243 })
  await expect(service.save('a', 2025, { ...overlap, travelDays: 125, secondTravelDays: 140 }))
    .rejects.toMatchObject({ code: 'FAHRTAGE_WIDERSPRUCH' })
})

it('allows stated travel alongside home work with no other workplace from 2023', async () => {
  const input = { ...INPUTS, vacationDays: 60, sickDays: 0, publicHolidays: 10, homeOfficeDays: 100, travelDays: 180 }
  const service = new CommuteService(fakeRepository())
  await expect(service.save('a', 2025, { ...input, otherWorkplaceAvailable: true })).rejects.toMatchObject({ code: 'FAHRTAGE_WIDERSPRUCH' })
  expect(await service.save('a', 2025, { ...input, otherWorkplaceAvailable: false })).toMatchObject({ workdays: { commuteDays: 180 } })
})
