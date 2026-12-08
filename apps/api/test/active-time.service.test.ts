// Fast, no-DB tier (ADR-0004): the active time per tax year (ADR-0126 §6).
import { describe, expect, it } from 'vitest'
import { ActiveTimeService } from '../src/active-time/active-time.service.js'
import { FakeActiveTimeRepository } from './fakes/fake-active-time.repository.js'

const USER = 'user-active'

describe('the active time', () => {
  it('counts by default and sums the minutes of a year', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 5)
    await service.add(USER, 2026, 3)
    await service.add(USER, 2025, 1)
    expect(await service.state(USER)).toEqual({ tracking: true, years: [{ year: 2025, minutes: 1 }, { year: 2026, minutes: 8 }] })
  })

  it('stores nothing while it is switched off, and keeps what was counted', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 4)
    expect((await service.setTracking(USER, false)).tracking).toBe(false)
    await service.add(USER, 2026, 5)
    expect((await service.state(USER)).years).toEqual([{ year: 2026, minutes: 4 }])
  })

  it('deletes every year and keeps the switch', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 4)
    await service.setTracking(USER, false)
    expect(await service.deleteAll(USER)).toEqual({ tracking: false, years: [] })
  })

  it('keeps each account to itself', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 4)
    expect((await service.state('other')).years).toEqual([])
  })
})
