import { isIsoDate, toIsoDate } from '../common/dates'

export type ReplyAttachment = { id: string; year: number; people: string[]; kind: string; objects: string[]; allowed: boolean }
export type RequestItem = { page: number; excerpt: string; task: string; person: 'A' | 'B'; object: string; text: string
  files: {id: string; hash: string}[]; without: boolean; checked: boolean }
export type OfficeLetter = {
  kind: 'advance' | 'assessment' | 'request' | 'other'; years: number[]; office: string; ref: string; due: string
  duePage: number; dueQuote: string; confirmed: boolean; items: RequestItem[]
  sent: { day: string; proof: string; version: string } | null
}

function classify(text: string): OfficeLetter['kind'] {
  if (/vorauszahlungsbescheid|bescheid über.*vorauszahlungen/i.test(text)) return 'advance'
  if (/steuerbescheid|bescheid (für \d{4} )?über.*steuer/i.test(text)) return 'assessment'
  if (/anforderung|unterlagen nachreichen|bitte (?:reichen|legen|senden|übersenden|erläutern|weisen)|rückfrage/i.test(text)) return 'request'
  return 'other'
}

/** @pure-helper Build a blank, unconfirmed task. Only the cited line is retained. */
export function requestItem(task = '', page = 0, excerpt = ''): RequestItem {
  return { page, task, excerpt, person:'A', object:'', text:'', files:[], without:false, checked:false }
}

function deadline(lines: { page: number; text: string }[]) {
  const hints = lines.filter(l => /\b(?:frist|spätestens|bis zum|bis spätestens|bis \d|innerhalb|termin)\b/i.test(l.text))
  const dates = hints.flatMap(l => [...l.text.matchAll(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g)].map(m => toIsoDate(m[0])))
  const clear = new Set(dates).size === 1 && dates.length === hints.length && !hints.some(h => /innerhalb|wochen|tage/i.test(h.text))
  return { due: clear ? dates[0] ?? '' : '', duePage: hints[0]?.page ?? 0, dueQuote: hints.map(h => h.text).join(' / ').slice(0,500) }
}

/** @pure-helper Local, untrusted text. No action, automatic scheduling or changes to a return. */
export function readRequest(pages: readonly string[], _year: number): OfficeLetter {
  const lines = pages.slice(0,100).flatMap((page,i) => page.slice(0,30000).split(/\r?\n/).map(line =>
    ({ page:i+1, text:line.trim().slice(0,500) })).filter(l => l.text))
  const text = lines.map(l => l.text).join('\n')
  const kind = classify(text)
  const years = [...new Set(lines.filter(l => /steuer|veranlagung|jahr|zeitraum/i.test(l.text)).flatMap(l =>
    [...l.text.matchAll(/(?<![.\d])20\d\d\b/g)].map(m => Number(m[0]))))].sort()
  const items = new Map<string, RequestItem>()
  if (kind === 'request') for (const l of lines) {
    const task = /^(?:[-•–*]|\d{1,2}[).])\s*(.+)$/u.exec(l.text)?.[1] ??
      (/^bitte (reichen|legen|senden|erläutern|weisen|übersenden)/i.test(l.text) && !/folgende|bis zum/i.test(l.text) ? l.text : '')
    if (task && !items.has(task) && items.size < 40) items.set(task, requestItem(task, l.page, l.text))
  }
  return { kind, years, confirmed:false, ...deadline(lines),
    office: lines.find(l => /^finanzamt\s/i.test(l.text))?.text.slice(0,160) ?? '',
    ref: /(?:aktenzeichen|az\.?|steuernummer)[: \t]+([a-z0-9/.-]{3,80})/i.exec(text)?.[1] ?? '',
    items: [...items.values()], sent: null }
}

/** @pure-helper Never select implicitly. Filter by all confirmed dimensions before showing any file metadata. */
export function letterCandidates(item: RequestItem, year: number, sources: readonly ReplyAttachment[]) {
  return sources.filter(s => s.allowed && s.year === year && s.people.includes(item.person) &&
    (!item.object || s.objects.includes(item.object)))
}

/** @pure-helper Stable numbering in order of first use. */
export function attachmentIds(letter: OfficeLetter) {
  return [...new Set(letter.items.flatMap(t => t.files.map(f => f.id)))]
}

/** @pure-helper A missing or no-longer-accessible document must stop the handoff. */
export function letterIssues(letter: OfficeLetter, year: number, sources: readonly ReplyAttachment[] = []) {
  const issues = new Set<string>()
  if (!letter.confirmed || letter.kind !== 'request') issues.add('confirm')
  if (!letter.office.trim() || !letter.ref.trim()) issues.add('recipient')
  if (!letter.due || !isIsoDate(letter.due)) issues.add('deadline')
  if (!letter.items.length) issues.add('task')
  const hashes = new Map<string,string>()
  for (const item of letter.items) {
    if (!item.task.trim()) issues.add('task')
    if (!item.text.trim() || !item.checked) issues.add('answer')
    if (item.without === !!item.files.length) issues.add('files')
    const eligible = letterCandidates(item,year,sources)
    for (const f of item.files) {
      if (!eligible.some(s => s.id === f.id) || !f.hash || (hashes.has(f.id) && hashes.get(f.id) !== f.hash)) issues.add('files')
      hashes.set(f.id,f.hash)
    }
  }
  return [...issues]
}

export type Delivery = { version:string; state:'ready'|'waiting'|'unknown'|'received'|'rejected'; receipt?:string }
/** @pure-helper Test transport contract. After a lost acknowledgement only query the same version, never resend. */
export async function deliverReply(delivery: Delivery, confirmedVersion: string, send: (id:string) => Promise<string | null>,
  lookup: (id:string) => Promise<string | null>) {
  if (delivery.version !== confirmedVersion || !confirmedVersion || !['ready','unknown'].includes(delivery.state)) return
  const retry = delivery.state === 'unknown'
  delivery.state = 'waiting'
  try {
    const receipt = await (retry ? lookup : send)(confirmedVersion)
    if (receipt) { delivery.state = 'received'; delivery.receipt = receipt }
    else delivery.state = retry ? 'unknown' : 'rejected'
  } catch { delivery.state = 'unknown' }
}
