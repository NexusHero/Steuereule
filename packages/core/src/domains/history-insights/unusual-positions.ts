import { HISTORY_INSIGHT_RULES } from '../../math/tax-parameters'

export interface UnusualPosition {
  readonly position: string
  readonly value: number
  readonly median: number
  /** The earlier years the median was taken over, nearest first. */
  readonly basedOnYears: readonly number[]
}

const medianOf = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length / 2
  return sorted.length % 2 === 1 ? sorted[(sorted.length - 1) / 2]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/**
 * Positions that are unusual against the user's own earlier years (ADR-0120): at least twice the median of the
 * same position in up to three earlier years with a value, and at least 1.000 € above it. It marks where the
 * tax office often asks (§ 88 AO: the office investigates the facts; § 90 AO: the taxpayer's duty to cooperate)
 * and does not judge the value.
 */
export function unusualPositions(input: {
  readonly year: number
  /** Position → amount of the year before filing; null or absent = no value. */
  readonly positions: Readonly<Record<string, number | null | undefined>>
  readonly earlierYears: ReadonlyArray<{ readonly year: number; readonly positions: Readonly<Record<string, number | null | undefined>> }>
}): UnusualPosition[] {
  const { multipleOfMedian, minExcessEur, earlierYears } = HISTORY_INSIGHT_RULES.unusualPosition
  const earlier = input.earlierYears.filter((y) => y.year < input.year).sort((a, b) => b.year - a.year)
  return Object.entries(input.positions).flatMap(([position, value]) => {
    if (value === null || value === undefined) return []
    const withValue = earlier.flatMap((y) => (y.positions[position] === null || y.positions[position] === undefined ? [] : [{ year: y.year, value: y.positions[position]! }])).slice(0, earlierYears)
    if (withValue.length === 0) return []
    const median = medianOf(withValue.map((y) => y.value))
    if (value < multipleOfMedian * median || value - median < minExcessEur) return []
    return [{ position, value, median, basedOnYears: withValue.map((y) => y.year) }]
  })
}
