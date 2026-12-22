import { exactCentsFromText, type Cents } from '../common/cents'
import { ASSESSMENT_POSITION_IDS, type AssessmentPositionId } from './assessment'
import { parseAssessmentNotice } from './assessment-notice'

type Field = AssessmentPositionId | 'vorauszahlungen' | 'lohnsteuer'
const labels = new Map<string, Field>([
  ['vorauszahlungen', 'vorauszahlungen'], ['einkommensteuer', 'festgesetzteSteuer'],
  ['anrechenbare steuern', 'anrechnung'], ['lohnsteuer', 'lohnsteuer'],
])
export type ComparisonValues = Partial<Record<Field, { amount: Cents; page?: number; line?: string }>>
type Result = { kind: 'ready'; values: ComparisonValues } | { kind: 'year' | 'people' | 'empty' | 'ambiguous' }

const heading = /(?:bescheid|steuerberechnung|einkommensteuer(?:erklärung)?|veranlagungszeitraum|steuerjahr)(?: für(?: das jahr)?)? (20\d\d)\b(?![,.]\d)/giu
const extra = /^(vorauszahlungen|einkommensteuer|anrechenbare steuern|lohnsteuer) ?(?:: ?)?(\d{1,3}(?:\.\d{3})+|\d{1,9})(,\d{2})?(?: ?(?:€|eur))?$/i

// Stage only domestic amounts. A currency code immediately before/after an amount
// is significant even on rows handled by the more permissive notice parser.
function domestic(line: string) {
  return !/[%‰$£¥]|\bprozent\b|\b(?:franken|dollar|pfund|fr\.|chf)\b/i.test(line) &&
    !/(?:\d\s*(?!eur\b)[a-z]{3}\b|\b(?!eur\b)[a-z]{3}\s*\d)/i.test(line)
}

const sections = /^person ([AB])\b[\s:–-]*/i
const headerOnly = /^einkommensteuer ?(?:: ?)?20\d\d$/i

/** @pure-helper — Filed summaries and advisor extracts are only compared. They never become a notice or change an answer. */
export function readComparison(pages: readonly string[], year: number, type: 'einzel' | 'zusammen', withLocalSource = false): Result {
  const full = pages.join('\n').normalize('NFC')
  // A single linear pass absorbs separators and OCR line wrapping. Keep the
  // original text for the position parser and its page references.
  const headings = full.replace(/[\s:–—-]+/gu, ' ')
  const years = new Set([...headings.matchAll(heading)].map(match => Number(match[1])))
  if (years.size !== 1 || !years.has(year)) return { kind: 'year' }
  if ((type === 'einzel' ? /zusammenveranlagung/i : /einzelveranlagung/i).test(full)) return { kind: 'people' }
  const values: ComparisonValues = {}
  let future = false
  let ambiguous = false
  let person: 'A' | 'B' | undefined
  for (const [index, raw] of pages.entries()) {
    const page = raw.normalize('NFC')
    const add = (field: Field, amount: Cents, line: string) => {
      if (values[field] && values[field]?.amount !== amount) ambiguous = true
      else values[field] ??= { amount, page: index + 1, ...(withLocalSource ? { line } : {}) }
    }
    const lines: string[] = []
    const flush = () => {
      parseAssessmentNotice(lines.join('\n'), (field, amount, line) => {
        if (person && field.endsWith('B')) ambiguous = true
        const column = person === 'B' && field.endsWith('A')
          ? ASSESSMENT_POSITION_IDS.find(id => id === field.slice(0, -1) + 'B') : undefined
        add(column ?? (field === 'anrechnung' ? 'lohnsteuer' : field), amount, line)
      })
      lines.length = 0
    }
    for (const rawLine of page.split(/\r?\n/)) {
      let line = rawLine.trim().replace(/\s+/gu, ' ')
      if (/^(?:festsetzung (?:der )?|bescheid über (?:die )?)?vorauszahlungen\s+(?:ab|für|zum)\b|^vorauszahlungsbescheid/i.test(line)) {
        flush()
        future = true
      }
      const settlement = /^abrechnung(?:\s+(?:für|der einkommensteuer))?[:\s]+(20\d\d)\b/i.exec(line)
      if (settlement) {
        flush()
        future = Number(settlement[1]) !== year
        person = undefined
        continue
      }
      if (future) continue
      const section = sections.exec(line)
      if (section) {
        flush()
        person = section[1]!.toUpperCase() === 'B' ? 'B' : 'A'
        if (person === 'B' && type === 'einzel') return {kind:'people'}
        line = line.slice(section[0].length)
      }
      if (!domestic(line) || headerOnly.test(line)) {
        lines.push('')
        continue
      }
      lines.push(line)
      if (line.length > 96) continue
      const match = extra.exec(line)
      if (!match || match[2]!.length > 12) continue
      const kind = match[1]!.toLowerCase()
      const key = labels.get(kind)
      if (!key) continue
      add(key, exactCentsFromText(match[2]!.replaceAll('.', '') + (match[3]?.replace(',', '.') ?? '')), line)
    }
    flush()
  }
  if (ambiguous) return { kind: 'ambiguous' }
  return Object.keys(values).length ? { kind: 'ready', values } : { kind: 'empty' }
}

/** @pure-helper — orders comparable amounts without interpreting the tax treatment. */
export function compareReturns(columns: readonly [ComparisonValues, ComparisonValues, ComparisonValues]) {
  const fields: Field[] = [...ASSESSMENT_POSITION_IDS, 'lohnsteuer', 'vorauszahlungen']
  return fields.flatMap(field => {
    const amounts = columns.map(values => values[field]?.amount ?? null)
    const known = new Set(amounts.filter(amount => amount !== null))
    return known.size ? [{ field, amounts, changed: known.size > 1 }] : []
  }).sort((a, b) => Number(b.changed) - Number(a.changed))
}
