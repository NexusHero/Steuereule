import { parseDate } from '../common/dates'

interface Interval {
  from?: string | null | undefined
  to?: string | null | undefined
  region?: string | null | undefined
}

/** @pure-helper — Review the reported periods, never infer wage shares or days worked from calendar days. */
export function employmentCoverage(year: number, intervals: readonly Interval[]) {
  const ranges: { from: number; to: number; region: string | null }[] = []
  for (const interval of intervals) {
    const start = interval.from == null ? { year, month: 1, day: 1 } : parseDate(interval.from)
    const end = interval.to == null ? { year, month: 12, day: 31 } : parseDate(interval.to)
    if (start?.year !== year || end?.year !== year) return null
    const from = Date.UTC(year, start.month - 1, start.day)
    const to = Date.UTC(year, end.month - 1, end.day)
    if (from > to) return null
    ranges.push({ from, to, region: interval.region ?? null })
  }
  return Array.from({ length: 12 }, (_, month) => {
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    const active = ranges.filter(r => r.from <= Date.UTC(year, month, days) && r.to >= Date.UTC(year, month, 1))
    let missing = 0
    let parallel = 0
    for (let day = 1; day <= days; day++) {
      const current = Date.UTC(year, month, day)
      const count = active.filter(r => r.from <= current && r.to >= current).length
      if (!count) missing++
      if (count > 1) parallel++
    }
    return { regions: active.map(r => r.region), missing, parallel }
  })
}
