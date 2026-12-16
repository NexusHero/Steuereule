import { asCents, majorText, type Cents, type WireMoney } from '../common/cents'
import { documentFieldCents } from './field-catalog'
import { invoiceMoney } from './invoice-money'

/** Treat punctuation between digits as part of the number. Do not borrow the
 * amount of a different statement, e.g. a wage before a donation. */
function clause(text: string, topic: RegExp): string | undefined {
  return text.split(/(?<!\d)\.|\.(?!\d)|[;\n!?]|,(?!\d)|\s(?:und|sowie)\s/i).find(part => topic.test(part))
}

export function moneyNear(text: string, topic: RegExp): WireMoney | null {
  const part = clause(text, topic)
  if (!part) return null
  const grouped = part.replace(/(?<![\d.,'’])(\d{1,3}(?: \d{3}){1,3}[.,]\d{2})(?!\d)/g, token => token.replaceAll(' ', ''))
  const result = invoiceMoney(grouped)
  return result.kind === 'exact' ? result.amount : null
}

/** Compatibility for callers asking for a whole number in German notation.
 * Never use an untagged value for a draft. */
export function extractAmountNear(text: string, topic: RegExp): number | null {
  const part = clause(text, topic)
  if (!part) return null
  const amount = moneyNear(part.replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+)(?!\d|[.,]\d)/g, token => token.replaceAll('.', '')), topic)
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
  return majorText(amount) === value ? '' : 'Für das Formular wird der Betrag von ' + display(amount) + ' auf ' + value + ' € aufgerundet. '
}

export const hasCurrency = (text: string): boolean => /€|[$£¥]|\b(?:eur(?:o)?|chf|franken|sfr|usd|gbp)\b/i.test(text)

function display(value: Cents): string {
  return majorText(value).replace('.', ',') + ' €'
}

const COURSE = /kurs|fortbildung|zertifikat|konferenz/i
type Course = { kind: 'ask' | 'clarify' } | { kind: 'draft'; cost: Cents | null; detail: string; reimbursed: boolean }

export function courseCosts(message: string): Course {
  // A relative clause can still describe the same course, e.g. "eine
  // Fortbildung, die hat mich 850 € gekostet".
  const fee = eurosNear(message.replace(/,\s+(?:die|der|das)\s+(?:hat mich|kostete)\s+/i, ' '), COURSE)
  const count = message.match(/€|(?<!\p{L})eur(?:o)?\b/giu)?.length ?? 0
  const reimbursed = /erstatt|zuschuss|übernommen|ersetzt|arbeitgeber.*(?:zahlt|bezahlt|trägt)/i.test(message) &&
    !/\bkeine? (?:erstattung|zuschuss)\b/i.test(message)
  if (!reimbursed) {
    if (hasCurrency(message) && (count !== 1 || !fee)) return { kind: 'ask' }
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
