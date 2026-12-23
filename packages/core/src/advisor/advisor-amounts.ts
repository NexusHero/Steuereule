import { formatEur } from '../common/format'
import { asCents, euroFromCents, majorText, type Cents, type WireMoney } from '../common/cents'
import { documentFieldCents } from '../interview/field-catalog'
import { currencyCount, hasNonEuroCurrency, invoiceMoney } from '../interview/invoice-money'

/** Keep 1.250 and 1.250,49 intact. Never join digits across a calendar date. */
export function withoutCalendarDates(text: string): string {
  return text.replace(/(?<![\d.,])(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.(?:\d{4}|\d{2})?(?![\d,])/g, ' Datum ')
}

/** Treat punctuation between digits as part of the number. Do not borrow the
 * amount of a different statement, e.g. a wage before a donation. */
function clause(text: string, topic: RegExp): string | undefined {
  return withoutCalendarDates(text).split(/(?<!\d)\.|\.(?!\d)|[;\n!?]|,(?!\d)|\s(?:und|sowie)\s/i).find(part => topic.test(part))
}

export function moneyNear(text: string, topic: RegExp): WireMoney | null {
  const part = clause(text, topic)
  if (!part) return null
  const grouped = part.replace(/(?<![\d.,'’])(\d{1,3}(?: \d{3}){1,3}[.,]\d{2})(?!\d)/g, token => token.replaceAll(' ', ''))
  // In typed German monetary amounts the dot groups thousands. Leave
  // invoice lines alone: unit prices on receipts can have three decimals.
  const normalized = grouped.replace(/(?<![\d.,'’])([1-9]\d{0,2}(?:\.\d{3})+)(?!\d|[.,]\d)/g, token => token.replaceAll('.', ''))
  const result = invoiceMoney(normalized)
  return result.kind === 'exact' ? result.amount : null
}

/** Compatibility for callers asking for a whole number in German notation.
 * Never use an untagged value for a draft. */
export function extractAmountNear(text: string, topic: RegExp): number | null {
  const amount = moneyNear(text, topic)
  if (!amount) return null
  const units = 'cent' in amount ? amount.cent : amount.rappen
  return units > 0 && units % 100 === 0 ? units / 100 : null
}

export function eurosNear(text: string, topic: RegExp): Cents | null {
  const amount = moneyNear(text, topic)
  return amount && 'cent' in amount && amount.cent > 0 ? amount.cent : null
}

export function expenseText(field: string, amount: Cents): string {
  return majorText(documentFieldCents('interview', field, amount))
}

export function roundingNote(amount: Cents, value: string): string {
  return majorText(amount) === value ? '' : 'Für das Formular wird der Betrag von ' + display(amount) + ' auf ' + formatEur(Number(value)) + ' aufgerundet. '
}

export const hasCurrency = (text: string): boolean => currencyCount(text) > 0 || hasNonEuroCurrency(text)

export function askForAmount(text: string, example: string): string {
  const why = hasNonEuroCurrency(text) ? 'Wie hoch ist dein eigener Anteil in Euro?' : 'Ich konnte den Betrag nicht sicher lesen. Kannst du ihn direkt hinter das Stichwort schreiben?'
  return why + ' Zum Beispiel „' + example + '“.'
}

export function multipleAmounts(text: string): boolean {
  if (currencyCount(text) > 1) return true
  return /\d\s*(?:[+&]|und|oder|sowie)\s*\d/i.test(text) ||
    /(?:€|\b(?:eur(?:o)?|chf))\s*(?:[+&]|und|oder|sowie)\s*\d[\d.,'’]*(?:\s*$|\s+(?!km\b|kilometer\b|tage\b))/i.test(text)
}

function display(value: Cents): string {
  return formatEur(euroFromCents(value))
}

const COURSE = /kurs|fortbildung|zertifikat|konferenz/i
type Course = { kind: 'ask' | 'clarify' } | { kind: 'draft'; cost: Cents | null; detail: string; reimbursed: boolean }

export function courseCosts(message: string): Course {
  // A relative clause can still describe the same course, e.g. "eine
  // Fortbildung, die hat mich 850 € gekostet".
  const fee = eurosNear(message.replace(/,\s+(?:die|der|das)\s+(?:hat mich|kostete)\s+/i, ' '), COURSE)
  const count = currencyCount(message)
  if (hasNonEuroCurrency(message)) return { kind: 'ask' }
  const reimbursed = /erstatt|zuschuss|übernommen|ersetzt|arbeitgeber.*(?:zahlt|bezahlt|trägt)/i.test(message) &&
    !/\bkeine? (?:erstattung|zuschuss)\b/i.test(message)
  if (!reimbursed) {
    if (hasCurrency(message) && (count !== 1 || multipleAmounts(message) || !fee)) return { kind: 'ask' }
    return { kind: 'draft', cost: fee, detail: '', reimbursed }
  }
  const refundTopic = /erstatt|zuschuss|übernommen|ersetzt|arbeitgeber/i
  const refund = eurosNear(message, refundTopic)
  if (!/\bsteuerfrei\b/i.test(message) || /nicht steuerfrei|steuerpflichtig|\?|unklar|falls|vielleicht/i.test(message) ||
      count !== 2 || !fee || !refund || refund > fee || clause(message, COURSE) === clause(message, refundTopic)) {
    return { kind: 'clarify' }
  }
  const cost = asCents(fee - refund)
  const detail = 'Von ' + display(fee) + ' Kursgebühr bleiben nach ' + display(refund) + ' steuerfreier Erstattung ' + display(cost) + ' Eigenanteil. '
  return { kind: 'draft', cost, detail, reimbursed }
}
