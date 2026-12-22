import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const day = 86400000
function utc(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return Number.NaN
  const time = Date.parse(value)
  return Number.isFinite(time) && new Date(time).toISOString() === value.replace('Z', '.000Z') ? time : Number.NaN
}

// A calendar month, clamped to the last day of the target month.
function nextMonth(time) {
  const date = new Date(time)
  const target = new Date(time)
  target.setUTCMonth(date.getUTCMonth() + 2, 0)
  target.setUTCDate(Math.min(date.getUTCDate(), target.getUTCDate()))
  return target.getTime()
}

export function incidentReview(kind, record, now) {
  if (!['vulnerability', 'incident'].includes(kind)) throw new Error('Unsupported incident type')
  const start = utc(record?.aware)
  const early = utc(record?.early)
  const notification = utc(record?.notification)
  const fix = utc(record?.mitigation)
  const final = utc(record?.final)
  const deadline = kind === 'incident' ? nextMonth(notification) : fix + 14 * day
  const iso = time => Number.isFinite(time) ? new Date(time).toISOString() : null
  return {
    earlyBy: iso(start + day),
    notificationBy: iso(start + 3 * day),
    finalBy: iso(deadline),
    passed: start <= early && early <= start + day && early <= notification && notification <= start + 3 * day &&
      notification <= final && final <= deadline && final <= now.getTime() &&
      (kind === 'incident' || fix <= final),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = incidentReview(process.argv[2], JSON.parse(readFileSync(0)), new Date())
  console.log(JSON.stringify(result))
  if (!result.passed) process.exitCode = 1
}
