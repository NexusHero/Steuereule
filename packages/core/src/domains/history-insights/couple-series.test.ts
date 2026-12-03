import { describe, expect, it } from 'vitest'
import { coupleAdvantageSeries } from './couple-series'

describe('coupleAdvantageSeries', () => {
  it('turns the comparisons of the Bescheid years into a series, oldest first, without a second calculation', () => {
    const series = coupleAdvantageSeries([
      { year: 2024, status: 'gerechnet', filedAs: 'zusammen', approximate: true, jointSaving: 900, jointSavingRange: { from: 700, to: 1100 } },
      { year: 2023, status: 'gerechnet', filedAs: 'einzel', approximate: false, jointSaving: -50, jointSavingRange: null },
    ])
    expect(series.points).toEqual([
      { year: 2023, filedAs: 'einzel', approximate: false, advantage: { kind: 'exact', value: -50 }, better: 'einzel' },
      { year: 2024, filedAs: 'zusammen', approximate: true, advantage: { kind: 'range', range: { from: 700, to: 1100 } }, better: 'zusammen' },
    ])
  })
  it('calls a range that crosses zero undecided and zero a tie', () => {
    const series = coupleAdvantageSeries([
      { year: 2022, status: 'gerechnet', filedAs: 'zusammen', approximate: true, jointSaving: 0, jointSavingRange: { from: -100, to: 300 } },
      { year: 2023, status: 'gerechnet', filedAs: 'einzel', approximate: false, jointSaving: 0, jointSavingRange: null },
    ])
    expect(series.points.map((p) => p.better)).toEqual(['offen', 'gleich'])
  })
  it('lists the years that could not be compared, with why', () => {
    const series = coupleAdvantageSeries([
      { year: 2022, status: 'unvollstaendig' },
      { year: 2023, status: 'tarif-fehlt' },
    ])
    expect(series.points).toEqual([])
    expect(series.unavailable).toEqual([
      { year: 2022, reason: 'unvollstaendig' },
      { year: 2023, reason: 'tarif-fehlt' },
    ])
  })
})
