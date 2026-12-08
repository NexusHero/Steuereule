// Fast, no-DB tier (ADR-0004): the active time per tax year (ADR-0126 §6).
import { describe, expect, it } from 'vitest'
import { ActiveTimeService } from '../src/active-time/active-time.service.js'
import { FakeActiveTimeRepository } from './fakes/fake-active-time.repository.js'

const USER = 'user-active'
/** A point in time, `minutes` after the start of the test's clock. */
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 8, 10, 0, 0) + minutes * 60_000)

describe('the active time', () => {
  it('counts by default and sums the minutes of a year', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 5, at(0))
    await service.add(USER, 2026, 3, at(3))
    await service.add(USER, 2025, 1, at(4))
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

  it('never counts ahead of the clock: two reports in the same minute count once', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 5, at(0))
    // A second tab, or a client that reports too much: no time has passed since the counted time reached.
    await service.add(USER, 2026, 5, at(0))
    await service.add(USER, 2026, 5, at(0.5))
    expect((await service.state(USER)).years).toEqual([{ year: 2026, minutes: 5 }])
    await service.add(USER, 2026, 5, at(2))
    expect((await service.state(USER)).years).toEqual([{ year: 2026, minutes: 7 }])
  })

  it('counts at most an hour in an hour, however often it is told', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    for (let minute = 0; minute <= 60; minute++) {
      await service.add(USER, 2026, 5, at(minute))
      await service.add(USER, 2025, 5, at(minute))
    }
    const total = (await service.state(USER)).years.reduce((sum, y) => sum + y.minutes, 0)
    // The first report may reach five minutes back; after that the clock sets the pace.
    expect(total).toBe(65)
  })

  it('counts at most five minutes after a pause', async () => {
    const service = new ActiveTimeService(new FakeActiveTimeRepository())
    await service.add(USER, 2026, 1, at(0))
    await service.add(USER, 2026, 5, at(600))
    await service.add(USER, 2026, 5, at(600))
    expect((await service.state(USER)).years).toEqual([{ year: 2026, minutes: 6 }])
  })
})
