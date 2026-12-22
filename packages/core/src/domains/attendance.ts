export const dayKinds = ['office', 'home', 'trip', 'leave', 'sick', 'free', 'unknown'] as const
export type DayKind = typeof dayKinds[number]
export type WorkDay = {
  date: string; job: 1 | 2; country: 'CH' | 'DE' | 'other' | 'unknown'; kind: DayKind
  returned: boolean | null; night: boolean | null; origin: 'ics' | 'pattern' | 'manual'; separate: boolean
}
export type AttendanceRecord = { days: WorkDay[]; applied: WorkDay[] | null }

const identity = (item: WorkDay) => item.date + '-' + item.job
const equal = (a: WorkDay, b: WorkDay) => a.kind === b.kind && a.country === b.country && a.night === b.night && a.returned === b.returned && a.separate === b.separate

/** @pure-helper Merge dates by employment without overwriting manual exceptions. */
export function editDays(existing: readonly WorkDay[], additions: readonly WorkDay[]) {
  const values = new Map(existing.map(item => [identity(item), item]))
  const conflicts: string[] = []
  let duplicates = 0
  for (const item of additions) {
    const current = values.get(identity(item))
    if (current && item.origin !== 'manual' && (item.origin !== 'pattern' || current.origin !== 'pattern')) {
      if (equal(current, item)) duplicates++
      else conflicts.push(item.date)
    } else values.set(identity(item), item)
  }
  return { days: [...values.values()].sort((a, b) => identity(a).localeCompare(identity(b))), conflicts, duplicates }
}

/** @pure-helper Remove only the still unchanged occurrences. */
export function undoImportedDays(existing: readonly WorkDay[], imported: readonly WorkDay[]) {
  const removable = new Map(imported.map(item => [identity(item), item]))
  return existing.filter(item => {
    const original = removable.get(identity(item))
    return !original || item.origin !== 'ics' || !equal(original, item)
  })
}

const totals = () => ({ work: 0, first: 0, second: 0, home: 0, trip: 0, sick: 0, leave: 0, foreign: 0, nights: 0, nonReturn: 0 })
export type AttendanceTotals = ReturnType<typeof totals>
function unresolvedDay(rows: WorkDay[]) {
  if (rows.length > 1 && (rows.some(d => !d.separate || d.kind === 'sick' || d.kind === 'leave') || rows[0]!.job === rows[1]!.job)) return true
  return rows.some(d => d.kind === 'unknown' || (
    ['office', 'trip', 'home'].includes(d.kind) && (d.country === 'unknown' ||
      (d.country === 'CH' && (d.returned === null || d.night === null)) || (d.returned && d.night))))
}

/** @pure-helper Calendar observations only. A trip abroad, a night away and a non-return are different facts. */
export function attendance(days: readonly WorkDay[]) {
  const months = Array.from({ length: 12 }, totals)
  const annual = totals()
  const byDate = new Map<string, WorkDay[]>()
  const unresolved: string[] = []
  for (const row of days) byDate.set(row.date, [...(byDate.get(row.date) ?? []), row])
  for (const [date, entries] of byDate) {
    const month = months[Number(date.slice(5, 7)) - 1]
    const rows = entries.filter(d => d.kind !== 'free')
    if (!month || unresolvedDay(rows)) { unresolved.push(date); continue }
    const work = rows.filter(d => ['office', 'trip', 'home'].includes(d.kind))
    for (const sum of [month, annual]) {
      if (work.length) sum.work++
      if (rows.some(d => d.kind === 'office' && d.job === 1)) sum.first++
      if (rows.some(d => d.kind === 'office' && d.job === 2)) sum.second++
      for (const key of ['home', 'trip', 'sick', 'leave'] as const) if (rows.some(d => d.kind === key)) sum[key]++
      if (work.some(d => d.country !== 'DE')) sum.foreign++
      if (work.some(d => d.night)) sum.nights++
      if (work.some(d => d.returned === false)) sum.nonReturn++
    }
  }
  return { months, annual, unresolved }
}
