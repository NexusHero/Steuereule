import { LETTER_LIMITS as limits } from '../common/product-limits'
import { isIsoDate, toIsoDate } from '../common/dates'

export type ReplyAttachment = { id: string; year: number; people: string[]; kind: string; objects: string[]; allowed: boolean }
export type RequestItem = { page: number; excerpt: string; task: string; person: 'A' | 'B'; object: string; text: string
  files: {id: string; hash: string}[]; without: boolean; checked: boolean }
export type OfficeLetter = {
  year:number; kind: 'advance' | 'assessment' | 'request' | 'other'; years: number[]; office: string; ref: string; due: string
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
  const hints = lines.filter(l => /\b(?:frist|spätestens|bis zum|bis spätestens|bis(?= \d)|innerhalb|termin)\b/i.test(l.text))
  const dates = hints.flatMap(l => [...l.text.matchAll(/\b\d{1,2}\.\d{1,2}\.\d{4}\b/g)].map(m => toIsoDate(m[0])))
  const clear = new Set(dates).size === 1 && dates.length === hints.length && !hints.some(h => /innerhalb|wochen|tage/i.test(h.text))
  return { due: clear ? dates[0] ?? '' : '', duePage: hints[0]?.page ?? 0, dueQuote: hints.map(h => h.text).join(' / ').slice(0,limits.excerpt) }
}

const months = new Set('jan januar feb februar mär märz maerz apr april mai jun juni jul juli aug august sep sept september okt oktober nov november dez dezember'.split(' '))

// A leading day or thousands separator looks like a numbered item in extracted PDF text.
function listContent(line: string) {
  const prefix = /^(?:[-•–*]|\d{1,2}[).])/u.exec(line)?.[0]
  if (!prefix) return null
  const text = line.slice(prefix.length).trimStart()
  if (prefix.endsWith('.')) {
    if (/^\d{1,2}\.\s*\d{2,4}\b/.test(text)) return null
    // Keep an instruction after the month or amount, e.g. "1. Juli 2025 – Lohnabrechnung einreichen".
    const month = /^([a-zä]+)\.?\s+\d{4}(?=$|\s*(?:frist\b|bis\b|[-–]\s*\d))/i.exec(text)?.[1]
    if (month && months.has(month.toLowerCase())) return null
    if (/^\d{3}(?:\.\d{3})*(?:,\d{2})?\s*(?:€|EUR|CHF)$/i.test(text) || /^\d{3}(?:\.\d{3})*,\d{2}$/.test(text)) return null
  }
  return text
}

/** @pure-helper Local, untrusted text. No action, automatic scheduling or changes to a return. */
export function readRequest(pages: readonly string[], year: number): OfficeLetter {
  const lines = pages.slice(0,limits.pages).flatMap((page,i) => page.slice(0,limits.pageChars).split(/[\r\n\u2028\u2029]/u).map(line =>
    ({ page:i+1, text:line.trim().slice(0,limits.excerpt) })).filter(l => l.text))
  const text = lines.map(l => l.text).join('\n')
  const kind = classify(text)
  const years = [...new Set(lines.filter(l => /steuer|veranlagung|jahr|zeitraum/i.test(l.text)).flatMap(l =>
    [...l.text.matchAll(/(?<![.\d])20\d\d\b/g)].map(m => Number(m[0]))))].sort((a,b) => a - b)
  const items = new Map<string, RequestItem>()
  if (kind === 'request') for (const [index,l] of lines.entries()) {
    // An empty marker still starts a list, but is not itself a task.
    const heading = l.text.endsWith(':') && listContent(lines[index+1]?.text ?? '') !== null
    const task = listContent(l.text) ??
      (/^bitte (reichen|legen|senden|erläutern|weisen|übersenden)/i.test(l.text) && !heading && !/folgende/i.test(l.text) ? l.text : '')
    if (task && !items.has(task) && items.size < limits.items) items.set(task, requestItem(task, l.page, l.text))
  }
  return { year, kind, years, confirmed:false, ...deadline(lines),
    office: lines.find(l => /^finanzamt\s/i.test(l.text))?.text.slice(0,limits.address) ?? '',
    ref: /(?:aktenzeichen|az\.?|steuernummer)[: \t]+([a-z0-9/.-]{3,80})/i.exec(text)?.[1] ?? '',
    items: [...items.values()], sent: null }
}

/** @pure-helper Never select implicitly. Filter by all confirmed dimensions before showing any file metadata. */
export function letterCandidates<T extends ReplyAttachment>(item: RequestItem, year: number, sources: readonly T[]) {
  const categories: [RegExp,RegExp][] = [
    [/lohnsteuerbescheinigung|lstb/i, /lohnsteuerbescheinigung|lstb/i],
    [/lohnausweis|schweizer.{0,60}lohn/i, /lohnausweis/i],
    [/spende|zuwendung/i, /spende|zuwendung|^(?:sonstiges)?$/i],
    [/renten(?:bezugsmitteilung|mitteilung|bescheid|nachweis)/i, /renten(?:bezugsmitteilung|mitteilung|bescheid|nachweis)/i],
    [/kranken(?:kasse|versicherung)/i, /krankenkasse/i],
    [/kapitalertr|steuerbescheinigung.{0,60}bank/i, /^steuerbescheinigung$/i],
  ]
  const match = categories.find(([task]) => task.test(item.task))?.[1]
  return sources.filter(s => s.allowed && s.year === year && s.people.includes(item.person) && (!match || match.test(s.kind)) &&
    (!item.object || s.objects.includes(item.object)))
}

/** @pure-helper Stable numbering in order of first use. */
export function attachmentIds(letter: OfficeLetter) {
  return [...new Set(letter.items.flatMap(t => t.files.map(f => f.id)))]
}

/** @pure-helper A missing or no-longer-accessible document must stop the handoff. */
export function letterIssues(letter: OfficeLetter, year: number, sources: readonly ReplyAttachment[] = []) {
  const issues = new Set<string>()
  if (letter.year !== year || (letter.years.length && !letter.years.includes(year))) issues.add('yearMismatch')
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

type AttachmentRecord = {
  id:string; kind:string|null; holders:string[]; holderTaxYear:number|null; hasFile:boolean; mimeType:string|null
  duplicateOf?: unknown; assignment:{ kind:string; taxYear?:number|null }
  filledFields: readonly {taxYear:number;instance?:string|null}[]
}
const extensions = new Map([['application/pdf','pdf'],['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']])
/** @pure-helper Same positive allow-list on the device and on the server when recording an external handoff. */
export function replySources<T extends AttachmentRecord>(docs:T[],year:number,partner:boolean) {
  return docs.flatMap(doc => {
    const extension = extensions.get(doc.mimeType ?? '')
    if (!extension || doc.duplicateOf || !doc.hasFile || doc.assignment.kind !== 'zugeordnet' || doc.assignment.taxYear !== year ||
        doc.holderTaxYear !== year || !doc.holders.length || doc.holders.some(id => id !== 'A' && !(id === 'B' && partner))) return []
    const objects = [...new Set(doc.filledFields.flatMap(f => f.taxYear === year && f.instance ? [String(f.instance)] : []))]
    return [{ id: doc.id, allowed:true, year, doc, extension, people: doc.holders, objects, kind: doc.kind ?? '' }]
  })
}

/** @pure-helper Stable across JSON key order. Bind a handoff to the exact text, recipient, references and original files. */
export function replyVersionInput(letter:OfficeLetter, list:readonly (ReplyAttachment & {extension:string})[]) {
  return JSON.stringify(['reply-v1',letter.year,letter.office,letter.ref,letter.due,
    letter.items.map(i => [i.task,i.text,i.person,i.object,i.without,i.files.map(f => [f.id,f.hash])]),
    attachmentIds(letter).map(id => {
      const item = list.find(s => s.id===id)
      return [id,item?.kind,item?.extension,item?.people,item?.objects]
    })])
}
