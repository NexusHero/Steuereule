import { centsFromEuro as eur } from '../../common/cents'
import { describe, expect, it } from 'vitest'
import { unusualPositions } from './unusual-positions'

const earlier = (year: number, positions: Record<string, number | null>) => ({ year, positions })

describe('unusualPositions', () => {
  it('flags a position at least twice the median of up to three earlier years and at least 1.000 € above it', () => {
    const found = unusualPositions({
      year: 2025,
      positions: { arbeitsmittel: eur(2_600) },
      earlierYears: [earlier(2024, { arbeitsmittel: eur(1_000) }), earlier(2023, { arbeitsmittel: eur(1_200) }), earlier(2022, { arbeitsmittel: eur(900) })],
    })
    expect(found).toEqual([{ position: 'arbeitsmittel', value: eur(2_600), median: eur(1_000), basedOnYears: [2024, 2023, 2022] }])
  })
  it('does not flag twice the median when it is less than 1.000 € above it', () => {
    expect(unusualPositions({ year: 2025, positions: { homeoffice: eur(800) }, earlierYears: [earlier(2024, { homeoffice: eur(300) })] })).toEqual([])
  })
  it('does not flag 1.000 € above the median when that is less than twice it', () => {
    expect(unusualPositions({ year: 2025, positions: { fahrtweg: eur(3_000) }, earlierYears: [earlier(2024, { fahrtweg: eur(2_200) })] })).toEqual([])
  })
  it('flags exactly at both limits', () => {
    expect(unusualPositions({ year: 2025, positions: { x: eur(2_000) }, earlierYears: [earlier(2024, { x: eur(1_000) })] })).toHaveLength(1)
  })
  it('takes the three nearest earlier years that have a value, skipping years without one and years that are not earlier', () => {
    const found = unusualPositions({
      year: 2025,
      positions: { x: eur(9_000) },
      earlierYears: [earlier(2026, { x: eur(1) }), earlier(2024, { x: null }), earlier(2023, { x: eur(100) }), earlier(2022, { x: eur(200) }), earlier(2021, { x: eur(300) }), earlier(2020, { x: eur(50_000) })],
    })
    expect(found).toEqual([{ position: 'x', value: eur(9_000), median: eur(200), basedOnYears: [2023, 2022, 2021] }])
  })
  it('takes the mean of the two middle values for an even number of years', () => {
    const found = unusualPositions({ year: 2025, positions: { x: eur(5_000) }, earlierYears: [earlier(2024, { x: eur(1_000) }), earlier(2023, { x: eur(2_000) })] })
    expect(found[0]!.median).toBe(eur(1_500))
  })
  it('judges nothing without an earlier year with a value, and ignores a position without a value now', () => {
    expect(unusualPositions({ year: 2025, positions: { x: eur(9_000) }, earlierYears: [earlier(2024, { x: null })] })).toEqual([])
    expect(unusualPositions({ year: 2025, positions: { x: null }, earlierYears: [earlier(2024, { x: eur(1) })] })).toEqual([])
  })
})
