import { describe, expect, it } from 'vitest'
import { attendance, editDays, undoImportedDays, type WorkDay, type DayKind } from './attendance'

const day = (date: string, kind: DayKind = 'office', job: 1 | 2 = 1): WorkDay =>
  ({ date, kind, job, origin: 'manual', returned: true, night: false, country: 'CH', separate: false })
describe('actual calendar day, distinct routes', () => {
  it('requires explicit separate work and counts the calendar day once', () => {
    const data = [day('2025-03-31'), day('2025-03-31','office',2), day('2025-04-01','home',2),
      { ...day('2025-04-05','trip',2), returned: false, night: true }, day('2025-04-07','sick',2)]
    expect(attendance(data).unresolved).toEqual(['2025-03-31'])
    const total = attendance(data.map(row => ({ ...row, separate: true })))
    expect(total.annual).toMatchObject({ first: 1, second: 1, home: 1, trip: 1, sick: 1, work: 3, nights: 1, nonReturn: 1 })
    expect(total.months[2]?.work).toBe(1)
    expect(total.months[3]?.work).toBe(2)
    expect(attendance([{ ...day('2025-03-31'), returned: null }]).unresolved).toHaveLength(1)
  })
  it('protects edits, permits replacing patterns, previews conflicts and undoes only intact imports', () => {
    const manual = day('2025-03-01','leave')
    const source = [day('2025-03-01'),day('2025-03-02'),day('2025-03-03')].map(d => ({ ...d, origin: 'ics' as const }))
    const result = editDays([manual], source)
    expect(result.conflicts).toEqual(['2025-03-01'])
    expect(result.days[0]).toEqual(manual)
    expect(editDays(result.days, source).duplicates).toBe(2)
    const changed = editDays(result.days, [day('2025-03-02', 'home')])
    expect(undoImportedDays(changed.days, source)).toEqual([manual, day('2025-03-02','home')])
    const pattern = { ...manual, origin: 'pattern' as const }
    expect(editDays([manual], [pattern]).days[0]).toEqual(manual)
    expect(editDays([pattern], [{ ...pattern, kind: 'free' }]).days[0]?.kind).toBe('free')
  })
})
