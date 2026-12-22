import { expect, it } from 'vitest'
import { calendarImport } from './calendarImport'

const event = (content: string) => 'BEGIN:VEVENT\n' + content + '\nEND:VEVENT'
const file = (...events: string[]) => ['BEGIN:VCALENDAR','VERSION:2.0',...events.map(event),'END:VCALENDAR'].join('\r\n')
it('imports only work facts, respects DST, cancellation, exclusions, private entries and exclusive end dates', () => {
  const input = file(
    'UID:job\nDTSTART;TZID=Europe/Zurich:20250323T090000\nDTEND;TZID=Europe/Zurich:20250323T170000\nRRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;TZID=Europe/Zurich:20250413T090000\nSUMMARY:Büro\nATTENDEE:mailto:hidden@example.test',
    'UID:job\nRECURRENCE-ID;TZID=Europe/Zurich:20250406T090000\nSTATUS:CANCELLED',
    'UID:priv\nCLASS:PRIVATE\nDTSTART;VALUE=DATE:20250509\nSUMMARY:Urlaub privat',
    'UID:leave\nDTSTART;VALUE=DATE:20251230\nDTEND;VALUE=DATE:20260103\nSUMMARY:Urlaub\nDESCRIPTION:secret',
    'UID:other\nDTSTART:20250401T223000Z\nDTEND:20250401T230000Z\nSUMMARY:Homeoffice',
  )
  const result = calendarImport(input, { from: '2025-01-01', to: '2025-12-31', job: 1, country: 'CH' })
  expect(result.days.map(d => d.date)).toEqual(['2025-03-23','2025-03-30','2025-04-02','2025-12-30','2025-12-31'])
  expect(result.days[2]?.kind).toBe('home')
  expect(JSON.stringify(result)).not.toMatch(/hidden|secret|privat/i)
  expect(result.skipped).toBeGreaterThan(0)
})
it('flags unknown time zones and unbounded series, even with no matches', () => {
  const data = file('UID:1\nDTSTART;TZID=Nowhere/X:20250402T080000\nSUMMARY:Dienstreise',
    'UID:2\nDTSTART;VALUE=DATE:20250401\nRRULE:FREQ=DAILY\nSUMMARY:Urlaub')
  expect(calendarImport(data, { from: '2025-01-01', to: '2025-12-31', job: 2, country: 'DE' })).toEqual({ days: [], skipped: 2 })
})

it.each(['EXDATE:20250330T070000Z','END:VEVENT\nBEGIN:VEVENT\nUID:work\nRECURRENCE-ID:20250330T070000Z\nSTATUS:CANCELLED'])('matches UTC exclusions after spring forward: %s', exception => {
  const input = file('UID:work\nSUMMARY:Homeoffice\nDTSTART;TZID=Europe/Zurich:20250323T090000\nDTEND;TZID=Europe/Zurich:20250323T100000\nRRULE:FREQ=WEEKLY;COUNT=4\n' + exception)
  expect(calendarImport(input,{from:'2025-01-01',to:'2025-12-31',job:1,country:'DE'}).days.map(d=>d.date)).toEqual(['2025-03-23','2025-04-06','2025-04-13'])
})

it.each([['070000',4],['065959',3]] as const)('compares UNTIL in the zone of the final occurrence %s', (end, count) => {
  const s = file('UID:week\nDTSTART;TZID=Europe/Zurich:20250323T090000\nRRULE:FREQ=WEEKLY;UNTIL=20250413T' + end + 'Z\nSUMMARY:Büro')
  const result = calendarImport(s,{ from:'2025-03-01', to:'2025-05-01', job:1, country:'CH' })
  expect(result.days).toHaveLength(count)
  expect(result.skipped).toBe(0)
})

it.each([
  ['20250323T090000','20250413T065959Z',3],
  ['20250323T090000','20250413T070000Z',4],
  ['20251012T090000','20251102T075959Z',3],
  ['20251012T090000','20251102T080000Z',4],
] as const)('compares UTC cutoff once even with embedded VTIMEZONE %s %s', (start, end, count) => {
  const zone = [
    'BEGIN:VTIMEZONE','TZID:Europe/Zurich','BEGIN:DAYLIGHT','DTSTART:19700329T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU','TZOFFSETFROM:+0100','TZOFFSETTO:+0200','END:DAYLIGHT',
    'BEGIN:STANDARD','DTSTART:19701025T030000','RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
    'TZOFFSETFROM:+0200','TZOFFSETTO:+0100','END:STANDARD','END:VTIMEZONE',
  ]
  const data = ['BEGIN:VCALENDAR','VERSION:2.0',...zone,'BEGIN:VEVENT','UID:job','SUMMARY:Büro',
    'DTSTART;TZID=Europe/Zurich:'+start,'RRULE:FREQ=WEEKLY;UNTIL='+end,'END:VEVENT','END:VCALENDAR']
  expect(calendarImport(data.join('\r\n'), {from:'2025-01-01', to:'2025-12-31', job:1, country:'CH'}).days).toHaveLength(count)
})
