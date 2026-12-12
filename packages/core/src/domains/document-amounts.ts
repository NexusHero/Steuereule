import { WHOLE_EURO, centsFromEuro, euroFromCents, roundHalfUp, type Cents } from '../common/cents'

// The small reading steps the deterministic readers of German tax documents share: a printed euro
// amount, a printed date, the year a document is for. Each reader keeps its own rules on top.

// A number token is one run of digits, dots and commas (one character class: a linear search, Sonar S8786).
const NUMBER_TOKEN = /-?\d[\d.,]*/g
const GROUPED_AMOUNT = /^-?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/
const PLAIN_AMOUNT = /^-?\d{1,9}(?:,\d{1,2})?$/

/**
 * @pure-helper — the euro amounts printed on a line, in cents, in order. Dates, years after „für“ or
 * „Jahr“ and § numbers are skipped; a token that is neither a grouped nor a plain amount is no amount.
 */
export function printedAmountsCents(line: string): number[] {
  const withoutRefs = line
    .replace(/§\s*\d+[a-z]?(?:\s+abs\.?\s*\d+)?(?:\s+(?:satz|nr\.?)\s*\d+)*/gi, '')
    .replace(/\d{1,2}\.\d{1,2}\.\d{2,4}/g, '')
    .replace(/\b(?:f(?:ü|ue|u)r|jahr|kalenderjahr|veranlagungszeitraum)\s+(?:das\s+jahr\s+)?20\d\d\b/gi, '')
    .replace(/\bzeile\s+\d+\b/gi, '')
  return [...withoutRefs.matchAll(NUMBER_TOKEN)]
    .map((m) => m[0].replace(/[.,]$/, ''))
    .filter((token) => GROUPED_AMOUNT.test(token) || PLAIN_AMOUNT.test(token))
    .map((token) => centsFromEuro(Number(token.replace(/\./g, '').replace(',', '.'))))
}

/** @pure-helper — the dates printed on a line (dd.mm.yyyy), as ISO yyyy-mm-dd, in order. */
export function printedDates(line: string): string[] {
  return [...line.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g)]
    .filter(([, d, m]) => Number(d) >= 1 && Number(d) <= 31 && Number(m) >= 1 && Number(m) <= 12)
    .map(([, d, m, y]) => `${y}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`)
}

/** @pure-helper — the year a document says it is for („für 2025“, „Kalenderjahr 2025“, „Jahr 2025“), or null. */
export function documentYear(text: string): number | null {
  const m = /\b(?:f(?:ü|ue|u)r\s+(?:das\s+(?:kalender)?jahr\s+)?|kalenderjahr\s+|jahr\s+|veranlagungszeitraum\s+)(20\d\d)\b/i.exec(text)
  return m ? Number(m[1]) : null
}

/** @pure-helper — the document's lines, trimmed, without empty ones. */
export function documentLines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '')
}

/** @pure-helper — whole euros from cents, rounded half up, as the masks keep them. */
export function wholeEurosOfCents(cents: number): number {
  return euroFromCents(roundHalfUp(cents as Cents, WHOLE_EURO))
}
