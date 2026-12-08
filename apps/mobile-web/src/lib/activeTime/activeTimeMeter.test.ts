// ADR-0126 §6 — a minute counts when the user did something; a pause over five minutes does not count.
import { describe, expect, it } from 'vitest'
import { ActiveTimeMeter, MAX_GAP_MS } from './activeTimeMeter'

const MIN = 60_000

describe('ActiveTimeMeter', () => {
  it('counts the time between inputs and reports whole minutes, keeping the rest', () => {
    const m = new ActiveTimeMeter()
    m.input(0)
    m.input(2 * MIN)
    m.input(3.5 * MIN)
    expect(m.take()).toBe(3)
    m.input(4 * MIN)
    expect(m.take()).toBe(1)
    expect(m.take()).toBe(0)
  })

  it('does not count a pause over five minutes, but counts exactly five', () => {
    const m = new ActiveTimeMeter()
    m.input(0)
    m.input(MAX_GAP_MS + 1)
    expect(m.take()).toBe(0)
    m.input(MAX_GAP_MS + 1 + MAX_GAP_MS)
    expect(m.take()).toBe(5)
  })

  it('reports at most five minutes at once and keeps the rest for the next report', () => {
    const m = new ActiveTimeMeter()
    for (let i = 0; i <= 8; i++) m.input(i * MIN)
    expect(m.take()).toBe(5)
    expect(m.take()).toBe(3)
  })

  it('ignores a clock that went backwards and starts fresh after a reset', () => {
    const m = new ActiveTimeMeter()
    m.input(5 * MIN)
    m.input(4 * MIN)
    expect(m.take()).toBe(0)
    m.input(5 * MIN)
    m.reset()
    m.input(6 * MIN)
    expect(m.take()).toBe(0)
  })
})
