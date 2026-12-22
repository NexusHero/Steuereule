import ICAL from 'ical.js'
import { isIsoDate, type DayKind, type WorkDay } from '@steuereule/core'

type Scope = { from: string; to: string; job: 1 | 2; country: WorkDay['country'] }
type Event = InstanceType<typeof ICAL.Component>
type Time = InstanceType<typeof ICAL.Time>
const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
const oneDay = 86400000
const text = (e: Event, field: string) => String(e.getFirstPropertyValue(field) ?? '')
const key = (e: Event, value: string) => text(e, 'uid') + '/' + value
// Compare wall times in the supported Central European zones even when cancellations are UTC.
const civilTime = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23' })
function localKey(value:string) {
  if (!value.endsWith('Z')) return value
  const instant = Date.parse(value)
  if (!Number.isFinite(instant)) throw new RangeError()
  return berlin.format(instant) + 'T' + civilTime.format(instant)
}
const wall = (time: Time) => Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second)
const localDay = (instant: number, utc: boolean) => utc ? berlin.format(instant) : new Date(instant).toISOString().slice(0, 10)
const kinds: [DayKind, RegExp][] = [
  ['office', /\b(?:büro|buero|office|standort)\b/i],
  ['home', /\b(?:homeoffice|home office|remote|telearbeit)\b/i],
  ['trip', /\b(?:dienstreise|geschäftsreise|business trip)\b/i],
  ['sick', /\b(?:krank|krankheit|sick)\b/i],
  ['leave', /\b(?:urlaub|ferien|vacation|holiday)\b/i],
]

function classify(event: Event) {
  const title = text(event, 'summary').replace(/home office/ig, 'homeoffice')
  const labels = kinds.filter(([, pattern]) => pattern.test(title))
  if (labels.length !== 1 || /privat|abgesagt|cancelled/i.test(title)) return undefined
  return labels[0]![0]
}

function eventTime(event: Event) {
  const start = event.getFirstPropertyValue('dtstart')
  const end = event.getFirstPropertyValue('dtend')
  if (!(start instanceof ICAL.Time) || (end != null && !(end instanceof ICAL.Time)) || event.hasProperty('rdate') || event.hasProperty('duration')) return null
  // Local wall times use the same civil dates in these regions. UTC is converted for each occurrence separately.
  for (const prop of ['dtstart', 'dtend', 'exdate']) {
    const zone = event.getFirstProperty(prop)?.getParameter('tzid')
    if (zone && !['Europe/Berlin', 'Europe/Zurich', 'Europe/Vienna'].includes(String(zone))) return null
  }
  const utc = start.toString().endsWith('Z')
  if (end && (end.isDate !== start.isDate || utc !== end.toString().endsWith('Z'))) return null
  const duration = end ? wall(end) - wall(start) : start.isDate ? oneDay : 1
  if (duration <= 0 || duration > oneDay * 366) return null
  return { start, duration, utc }
}

function recurrenceIterator(rule: InstanceType<typeof ICAL.Recur> | null, start:Time, utc:boolean) {
  // ical.js treats local DTSTART values as floating without a VTIMEZONE.
  // Align the inclusive UTC cutoff with that wall clock, including DST on the cutoff date.
  if (!utc && rule?.until?.toString().endsWith('Z')) {
    rule.until = ICAL.Time.fromDateTimeString(localKey(rule.until.toString()))
  }
  // Compare civil times on both sides, even if a VTIMEZONE supplies an offset.
  const seed = utc || start.isDate ? start : ICAL.Time.fromDateTimeString(start.toString())
  return rule ? rule.iterator(seed) : null
}

function expand(event: Event, scope: Scope, overrides: Set<string>, budget: { left: number }) {
  const kind = classify(event)
  if (!kind || /private|confidential/i.test(text(event, 'class')) || /cancelled/i.test(text(event, 'status'))) return null
  const timing = eventTime(event)
  if (!timing) return null
  const { start, duration, utc } = timing
  const rule = event.getFirstPropertyValue('rrule')
  if (rule != null && (!(rule instanceof ICAL.Recur) || (!rule.count && !rule.until) || (rule.count ?? 1) > 2000 ||
      !['DAILY', 'WEEKLY'].includes(rule.freq) || rule.interval < 1 ||
      Object.keys(rule.parts).some(part => part !== 'BYDAY') || event.getAllProperties('rrule').length !== 1)) return null
  const exceptions = new Set(event.getAllProperties('exdate').flatMap(p => p.getValues().map(v => localKey(String(v)))))
  const dates = new Set<string>()
  const iter = recurrenceIterator(rule, start, utc)
  for (let recurring: Time | null = iter ? iter.next() : start; recurring; recurring = iter?.next() ?? null) {
    if (--budget.left < 0) throw new RangeError()
    const time = wall(recurring)
    const begin = localDay(time, utc)
    const last = localDay(time + duration - 1, utc)
    if (begin > scope.to) break
    const id = localKey(recurring.toString())
    if (last < scope.from || exceptions.has(id) || (!event.hasProperty('recurrence-id') && overrides.has(key(event, id)))) continue
    for (let date = begin; date <= last; date = localDay(Date.parse(date) + oneDay, false)) {
      if (--budget.left < 0) throw new RangeError()
      if (date >= scope.from && date <= scope.to) dates.add(date)
    }
  }
  return [...dates].map((date): WorkDay => ({
    date, job: scope.job, kind, country: kind === 'home' ? 'DE' : scope.country,
    origin: 'ics', returned: null, night: null, separate: false,
  }))
}

/** File content has no powers. Nothing but structured proposed days crosses the import boundary. */
export function calendarImport(input: string, scope: Scope) {
  if (input.length > 1000000 || !isIsoDate(scope.from) || !isIsoDate(scope.to) || scope.from > scope.to ||
      scope.from.slice(0, 4) !== scope.to.slice(0, 4)) throw new RangeError()
  const data = new ICAL.Component(ICAL.parse(input))
  if (data.name !== 'vcalendar') throw new RangeError()
  const events = data.getAllSubcomponents('vevent')
  const overrides = new Set(events.filter(e => e.hasProperty('recurrence-id')).map(e => key(e, localKey(text(e, 'recurrence-id')))))
  const days: WorkDay[] = []
  const budget = { left: 20000 }
  let skipped = 0
  for (const event of events) {
    const expanded = expand(event, scope, overrides, budget)
    if (!expanded) skipped++
    else days.push(...expanded)
  }
  return { days: days.sort((a, b) => a.date.localeCompare(b.date)), skipped }
}
