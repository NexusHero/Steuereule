import { centsFromEuro, WHOLE_EURO } from '../common/cents'
import { isIsoDate } from '../common/dates'
import { printedHolderName } from './document-assignment'
import {
  LSTB_SCAN_LINES, parseLstbTextDeterministically,
  type LstbExtractedField, type LstbExtractionResult, type LstbSvBreakdown,
} from './lstb-parser'

// Only the local review may show the tax class. Neither the extracted fields nor the
// fallback prompt may contain the original pages, the holder name or this metadata.
const HEADING = /^[ \t]*(?:Ausdruck der elektronischen[ \t]+)?Lohnsteuerbescheinigung\b/gim
const PERIOD = /(?:Bescheinigungszeitraum|Zeitraum)\s*(?::\s*)?(\d{2})\.(\d{2})\.(\d{4})?\s*(?:-|–|bis)\s*(\d{2})\.(\d{2})\.(\d{4})?/i

/** @pure-helper Separates printed certificate headings, deduplicating only identical pages. */
export function splitLstbCertificates(text: string) {
  const clean = text.replaceAll('\f', '\n')
  const starts = [...clean.matchAll(HEADING)].map(match => match.index)
  const pages = starts.length < 2 ? [clean] : starts.map((start, i) => clean.slice(i ? start : 0, starts[i+1]))
  return [...new Set(pages.map(page => page.trim()))].map(page => ({
    page, taxClass: /\bSteuerklasse\s*(?::\s*)?(VI|IV|V|I{1,3}|[1-6])\b/i.exec(page)?.[1]?.toUpperCase() ?? null,
    period: PERIOD.exec(page)?.[0] ?? null,
  }))
}

function sumCents(values: number[]) {
  return values.reduce((total, value) => total + centsFromEuro(value), 0) / WHOLE_EURO
}

function combine(parts: LstbExtractedField[], cents = false): LstbExtractedField {
  const calculation = parts.flatMap(part => part.calculation)
  const first = parts.find(part => part.value !== null) ?? parts[0]!
  if (!calculation.length) return first
  const amount = sumCents(calculation.map(term => term.amount))
  const problem = parts.find(part => part.status === 'pruefen')
  return {
    value: cents ? amount : Math.round(amount), calculation, sourceLines: calculation.map(term => term.line),
    status: problem ? 'pruefen' : 'ok', reason: problem?.reason ?? null,
  }
}

function combineCertificates(parts: LstbExtractionResult[]): LstbExtractionResult {
  const fields = {
    bruttoarbeitslohn: combine(parts.map(item => item.fields.bruttoarbeitslohn)),
    lohnsteuer: combine(parts.map(item => item.fields.lohnsteuer), true),
    sozialversicherung: combine(parts.map(item => item.fields.sozialversicherung)),
  }
  const lines = { ...parts[0]!.lines }
  for (const key of LSTB_SCAN_LINES) lines[key] = combine(parts.map(item => item.lines[key]), key === 'solidaritaetszuschlag')
  const svBreakdown = { ...parts[0]!.svBreakdown }
  for (const key of Object.keys(svBreakdown) as (keyof LstbSvBreakdown)[]) {
    const amounts = parts.map(item => item.svBreakdown[key]).filter(value => value !== null)
    svBreakdown[key] = amounts.length ? sumCents(amounts) : null
  }
  return { taxYear: parts[0]!.taxYear, fields, lines, svBreakdown, unresolvedFields: [...new Set(parts.flatMap(part => part.unresolvedFields))] }
}

/** @pure-helper Combines unambiguous rows for review. Incompatible BMF Anlage N columns require separate input. */
export function readLstbBundle(text: string) {
  const pages = splitLstbCertificates(text)
  const first = pages[0]!
  const parts = pages.map(({page}) => parseLstbTextDeterministically(page))
  if (pages.length === 1) return { extraction: parts[0]!, splitRequired: false, multiple: false }
  const year = parts[0]!.taxYear
  const holder = printedHolderName(first.page)
  const periods: {from: string; to: string}[] = []
  const valid = year !== null && holder !== null && pages.every(({page, taxClass}, index) => {
    const item = parts[index]!
    if (item.taxYear !== year || printedHolderName(page) !== holder || !taxClass || taxClass === '6' || taxClass === 'VI') return false
    if (item.fields.bruttoarbeitslohn.status !== 'ok' || item.fields.lohnsteuer.status !== 'ok') return false
    const match = PERIOD.exec(page)
    if (!match) return false
    const from = (match[3] ?? year) + '-' + match[2] + '-' + match[1]
    const to = (match[6] ?? year) + '-' + match[5] + '-' + match[4]
    if (!isIsoDate(from) || !isIsoDate(to) || !from.startsWith(String(year)) || !to.startsWith(String(year)) || from > to) return false
    if (periods.some(previous => previous.from <= to && previous.to >= from)) return false
    periods.push({from, to})
    return true
  })
  return { extraction: valid ? combineCertificates(parts) : parseLstbTextDeterministically(''), splitRequired: !valid, multiple: true }
}
