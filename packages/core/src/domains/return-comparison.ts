import { exactCentsFromText, type Cents } from '../common/cents'
import { ASSESSMENT_POSITION_IDS, type AssessmentPositionId } from './assessment'
import { parseAssessmentNotice } from './assessment-notice'

type Field = AssessmentPositionId | 'vorauszahlungen'
export type ComparisonValues = Partial<Record<Field, { amount: Cents; page?: number }>>
type Result = { kind: 'ready'; values: ComparisonValues } | { kind: 'year' | 'people' | 'empty' | 'ambiguous' }

const heading = /(?:bescheid|steuerberechnung|einkommensteuer(?:erklärung)?|veranlagungszeitraum|steuerjahr)(?: für(?: das jahr)?)? (20\d\d)\b(?![,.]\d)/giu
const extra = /^(vorauszahlungen|einkommensteuer|anrechenbare steuern|lohnsteuer) ?(?:: ?)?(\d{1,3}(?:\.\d{3})+|\d{1,9})(,\d{2})?(?: ?(?:€|eur))?$/i

/** @pure-helper — Filed summaries and advisor extracts are only compared. They never become a notice or change an answer. */
export function readComparison(pages: readonly string[], year: number, type: 'einzel' | 'zusammen'): Result {
  const full = pages.join('\n').normalize('NFC')
  // A single linear pass absorbs separators and OCR line wrapping. Keep the
  // original text for the position parser and its page references.
  const headings = full.replace(/[\s:–—-]+/gu, ' ')
  const years = new Set([...headings.matchAll(heading)].map(match => Number(match[1])))
  if (years.size !== 1 || !years.has(year)) return { kind: 'year' }
  if ((type === 'einzel' ? /zusammenveranlagung/i : /einzelveranlagung/i).test(full)) return { kind: 'people' }
  const values: ComparisonValues = {}
  let ambiguous = false
  for (const [index, raw] of pages.entries()) {
    const page = raw.normalize('NFC')
    const add = (field: Field, amount: Cents) => {
      if (values[field] && values[field]?.amount !== amount) ambiguous = true
      else values[field] ??= { amount, page: index + 1 }
    }
    const clean = page.split(/\r?\n/).filter(line => !/\b(?:CHF|Franken)\b/i.test(line))
    const parsed = parseAssessmentNotice(clean.join('\n'))
    for (const field of ASSESSMENT_POSITION_IDS) {
      const amount = parsed.positions[field]
      if (amount !== undefined) add(field, amount)
    }
    for (const line of clean) {
      if (line.length > 96) continue
      const match = extra.exec(line.trim().replace(/\s+/gu, ' '))
      if (!match || match[2]!.length > 12) continue
      const kind = match[1]!.toLowerCase()
      const key = kind === 'vorauszahlungen' ? 'vorauszahlungen' : kind === 'einkommensteuer' ? 'festgesetzteSteuer' : 'anrechnung'
      add(key, exactCentsFromText(match[2]!.replaceAll('.', '') + (match[3]?.replace(',', '.') ?? '')))
    }
  }
  if (ambiguous) return { kind: 'ambiguous' }
  return Object.keys(values).length ? { kind: 'ready', values } : { kind: 'empty' }
}

/** @pure-helper — orders comparable amounts without interpreting the tax treatment. */
export function compareReturns(columns: readonly [ComparisonValues, ComparisonValues, ComparisonValues]) {
  const fields: Field[] = [...ASSESSMENT_POSITION_IDS, 'vorauszahlungen']
  return fields.flatMap(field => {
    const amounts = columns.map(values => values[field]?.amount ?? null)
    const known = new Set(amounts.filter(amount => amount !== null))
    return known.size ? [{ field, amounts, changed: known.size > 1 }] : []
  }).sort((a, b) => Number(b.changed) - Number(a.changed))
}
